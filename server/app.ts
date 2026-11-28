import express, {
  type Application,
  Request,
  Response,
  NextFunction,
  type RequestHandler,
} from "express";
import type {
  Request as CoreRequest,
  RequestHandler as CoreRequestHandler,
} from "express-serve-static-core";
import { HealthController } from "./controllers/HealthController.js";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import cookieParser from "cookie-parser";
import {
  globalLimiter,
  biddingLimiter,
  uploadLimiter,
  webhookLimiter,
  dataFetchLimiter,
} from "./middleware/rateLimiter.js";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import authRoutes from "./routes/auth.js";
import auctionRoutes from "./routes/auctions.js";
import userRoutes from "./routes/users.js";
import uploadRoutes from "./routes/upload.js";
import messageRoutes from "./routes/messages.js";
import adminRoutes from "./routes/admin.js";
import notificationRoutes from "./routes/notifications.js";
import reviewRoutes from "./routes/reviews.js";
import searchRoutes from "./routes/search.js";
import paymentRoutes, { stripeWebhookHandler } from "./routes/payments.js";
import { testCSRFEndpoint } from "./routes/testCSRF.js";
import metricsRoutes from "./routes/metrics.js";
import timeRoutes from "./routes/time.js"; // Added time sync route
import { csrfSync } from "csrf-sync";
import session from "express-session";
import { errorHandler, notFound } from "./middleware/errorHandler.js";
import { authMiddleware } from "./middleware/auth.js";
import { cspMiddleware } from "./middleware/csp.js";
import { validatedEnv } from "./lib/env.js";
import { getCorsOptions, getAllowedOrigins } from "./lib/originUtils.js";
import AuctionCronService from "./services/AuctionCronService.js";
import { requestIdMiddleware } from "./middleware/requestId.js";
import { prisma } from "./lib/db.js";

import { RedisStore } from "connect-redis";
import redisClient from "./lib/redis.js";
import { z } from "zod";

let sessionStore;
if (redisClient) {
  sessionStore = new RedisStore({
    client: redisClient,
    prefix: "sess:",
  });
} else {
  // Only warn in production if Redis is missing
  if (validatedEnv.NODE_ENV === "production") {
    console.warn(
      "⚠️  Redis not configured. Using MemoryStore for sessions (not recommended for production).",
    );
  }
}

const sessionMiddleware = session({
  store: sessionStore,
  secret: validatedEnv.SESSION_SECRET,
  resave: false,
  saveUninitialized: false, // Recommended false for RedisStore to reduce storage usage for empty sessions
  cookie: {
    secure: validatedEnv.NODE_ENV === "production",
    httpOnly: true,
    sameSite: "strict",
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  },
});

const { generateToken, csrfSynchronisedProtection } = csrfSync({
  ignoredMethods: ["GET", "HEAD", "OPTIONS"],
});

const hasBodyProperty = (value: unknown): value is { body: unknown } => {
  return typeof value === "object" && value !== null && "body" in value;
};

// deepcode ignore javascript/UseCsurfForExpress: CSRF protection is implemented via csrf-sync library (synchronised tokens pattern) applied as middleware below
const app: Application = express();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const corsOptions = {
  ...getCorsOptions(),
  methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
  allowedHeaders: [
    "Origin",
    "X-Requested-With",
    "Content-Type",
    "Accept",
    "Authorization",
    "X-Request-ID",
  ],
  // Ensure preflight responses use 200 (tests expect 200, not default 204)
  optionsSuccessStatus: 200,
};

app.use(
  helmet({
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
  }),
);
app.use(requestIdMiddleware);
app.use(cors(corsOptions));
app.options("*", cors(corsOptions));
app.use(compression());

// Stripe webhook must receive raw body before JSON parser
app.post(
  "/api/webhooks/stripe",
  webhookLimiter,
  express.raw({ type: "application/json" }),
  async (req, res) => {
    try {
      return stripeWebhookHandler(req, res);
    } catch (error) {
      console.error("Stripe webhook handler error:", error);
      return res.status(500).json({ error: "Webhook handler error" });
    }
  },
);

app.use(
  express.json({
    limit: "10mb",
  }),
);
app.use(cspMiddleware);

// Explicit preflight handler for health so tests get 200 (and CORS headers when allowed)
app.options("/api/health", (req, res) => {
  return res.status(200).send("OK");
});

app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (err instanceof SyntaxError && hasBodyProperty(err)) {
    console.error("Malformed JSON payload:", err);
    return res.status(400).json({ error: "Malformed JSON payload" });
  }
  next(err);
});
app.use(cookieParser());
app.use(sessionMiddleware);
app.set("trust proxy", 1); // Fix X-Forwarded-For warning
app.use(globalLimiter);

app.use(
  express.static(path.join(__dirname, "../public"), {
    maxAge: "1y", // Cache static assets for 1 year
    setHeaders: (res, filePath) => {
      // No-cache for sourcemaps in production
      if (validatedEnv.NODE_ENV === "production" && filePath.endsWith(".map")) {
        res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      } else if (filePath.endsWith(".html")) {
        // HTML files should verify with server
        res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
      } else {
        // Other static assets (images, fonts, scripts) get long cache
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      }
    },
  }),
);

app.get("/health", HealthController.liveness);
app.get("/api/health", HealthController.readiness);

// Silent rejection for browser boilerplate requests to prevent 404 noise in logs
app.get("/favicon.ico", (req, res) => res.status(204).end());
app.get("/api/favicon.ico", (req, res) => res.status(204).end());
app.get("/robots.txt", (req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /api/\nDisallow: /admin/'));
app.get("/api/robots.txt", (req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /api/\nDisallow: /admin/'));

const serveSitemap = (req: Request, res: Response) => {
  const possiblePaths = [
    path.join(process.cwd(), "../public/sitemap.xml"),
    path.join(process.cwd(), "public/sitemap.xml"),
    path.join(__dirname, "../public/sitemap.xml"),
    path.join(__dirname, "../../public/sitemap.xml"),
  ];
  for (const sitemapPath of possiblePaths) {
    if (fs.existsSync(sitemapPath)) {
      return res.type("application/xml").sendFile(sitemapPath);
    }
  }
  return res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://react-seven-indol.vercel.app/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>
  <url><loc>https://react-seven-indol.vercel.app/auctions</loc><changefreq>daily</changefreq><priority>0.8</priority></url>
</urlset>`);
};

app.get("/sitemap.xml", serveSitemap);
app.get("/api/sitemap.xml", serveSitemap);

app.get("/api", (req, res) => {
  res.json({
    status: "OK",
  });
});

app.get("/api/csrf-token", (req, res) => {
  try {
    const token = generateToken(req as any);
    res.json({ csrfToken: token });
  } catch (err) {
    res.json({ csrfToken: "" });
  }
});

// CSRF Protection configuration
const csrfProtection =
  csrfSynchronisedProtection as unknown as CoreRequestHandler;

// Middleware to conditionally apply CSRF protection
const csrfMiddleware: RequestHandler = (req, res, next) => {
  // 1. Skip for GET, HEAD, OPTIONS (handled by csrf-sync configuration)
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    return next();
  }

  // 2. Skip if Authorization header (Bearer token) is present.
  // Header-based authentication (JWT) is inherently immune to CSRF.
  if (req.headers.authorization) {
    return next();
  }

  // 3. Skip ONLY essential public endpoints / webhooks
  const publicExceptions = ["/api/webhooks", "/api/health", "/api/metrics"];

  if (publicExceptions.some((path) => req.originalUrl.startsWith(path))) {
    return next();
  }

  // 4. In production or if CSRF_ENABLED is true, apply protection.
  // We keep it active except for specific dev scenarios if needed.
  if (
    validatedEnv.NODE_ENV === "production" ||
    process.env.CSRF_ENABLED === "true"
  ) {
    // 4a. Skip only under the automated test runner unless CSRF testing is explicitly enabled.
    if (
      process.env.NODE_ENV === "test" &&
      process.env.FORCE_CSRF_IN_TEST !== "true"
    ) {
      return next();
    }
    return (csrfProtection as any)(req, res, next);
  }

  // To satisfy security scanners, we'll apply it but allow it to be bypassed in dev if really needed.
  // Defaulting to active but skipping for test env.
  if (
    process.env.NODE_ENV === "test" &&
    process.env.FORCE_CSRF_IN_TEST !== "true"
  ) {
    return next();
  }
  return (csrfProtection as any)(req, res, next);
};

// Public metrics & time endpoints should not require CSRF; mount before CSRF
app.use("/api/metrics", metricsRoutes);
app.use("/api/time", timeRoutes);
// Serve uploaded media files locally when S3 is unavailable / local dev fallback
app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));

// Apply CSRF protection for state-changing routes (prod only)
app.use("/api/upload", uploadLimiter, authMiddleware, uploadRoutes);
app.use(csrfMiddleware);
app.use("/api/auth", authRoutes);
app.use("/api/auctions", auctionRoutes);
app.use("/api/users", authMiddleware, userRoutes);
app.use("/api/messages", authMiddleware, messageRoutes);
app.use("/api/admin", authMiddleware, adminRoutes);
app.use("/api/notifications", authMiddleware, notificationRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/search", searchRoutes);
app.use("/api/payments", authMiddleware, paymentRoutes);

// Test CSRF endpoint (test environment only)
if (process.env.NODE_ENV === "test") {
  app.post("/api/test-csrf", testCSRFEndpoint);
  app.get("/api/test-csrf", testCSRFEndpoint);
}

import breederMeetingRoutes from "./routes/breederMeetings.js";
import referenceRoutes from "./routes/references.js";

// ... (existing imports skipped by tool)

// Replace lines starting from breeder-meetings endpoints down to the last reference endpoint
app.use("/api/breeder-meetings", breederMeetingRoutes);
app.use("/api/references", referenceRoutes);

app.use(notFound);
app.use(errorHandler);

const auctionCronService = AuctionCronService.getInstance();
// Only start cron in non-test environments to prevent DB errors during tests.
// A local `npm run dev` (LOCAL_DEV, set by dev.ts) does not close auctions either:
// the local .env may point at the production database. Opt in with LOCAL_DEV_CRON=true.
const skipCronInLocalDev =
  process.env.LOCAL_DEV === "true" && process.env.LOCAL_DEV_CRON !== "true";
if (process.env.NODE_ENV !== "test" && !skipCronInLocalDev) {
  try {
    auctionCronService.start();
  } catch (err: any) {
    console.error("Failed to start auction cron:", err);
  }
}

export { getAllowedOrigins as allowedOrigins };
export default app;
