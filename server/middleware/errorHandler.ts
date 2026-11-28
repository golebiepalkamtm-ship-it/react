import { Request, Response, NextFunction } from 'express';
import logger from '../lib/logger.js';

export const notFound = (req: Request, res: Response, next: NextFunction) => {
  const error = new Error(`Not Found - ${req.originalUrl}`);
  res.status(404);
  next(error);
};

export const errorHandler = (
  error: Error & { code?: string },
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const traceId = (req as any).traceId || req.get("x-request-id");
  // Multer / upload specific errors -> normalize to 400
  if ((error as any).code === 'LIMIT_FILE_SIZE') {
    logger.warn(`File size limit exceeded: ${req.path}`, { ip: req.ip, traceId });
    return res.status(400).json({ error: 'File size exceeds limit', traceId });
  }

  // Multer/file-filter produced friendly messages
  if (error.message && /Dangerous file type not allowed|MIME type not allowed|File type validation failed|File contains malicious content/i.test(error.message)) {
    logger.warn(`Malicious file upload attempt: ${req.path}`, { ip: req.ip, message: error.message, traceId });
    return res.status(400).json({ error: error.message, traceId });
  }

  if ((error as any).code === 'EBADCSRFTOKEN') {
    logger.warn(`CSRF validation failed: ${req.path}`, { ip: req.ip, traceId });
    return res.status(403).json({
      error: 'Invalid or missing CSRF token',
      code: 'EBADCSRFTOKEN',
      traceId,
    });
  }

  const explicitStatus = (error as any).statusCode ?? (error as any).status;
  const statusCode =
    typeof explicitStatus === 'number' && explicitStatus >= 400
      ? explicitStatus
      : res.statusCode === 200
        ? 500
        : res.statusCode;
  
  // Avoid echoing raw error messages in production to mitigate XSS / info-leak.
  const isProd = process.env.NODE_ENV === 'production';
  const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] || c));
  
  let safeMessage = isProd ? 'Internal server error' : escapeHtml(String(error.message || 'Unknown error'));
  let errorCode = error.code || 'INTERNAL_ERROR';

  if (statusCode === 404) {
    safeMessage = 'Not found';
    errorCode = 'NOT_FOUND';
  }

  // Log the error
  logger.error('Unhandled error:', { 
    message: error.message, 
    stack: error.stack, 
    traceId, 
    path: req.originalUrl, 
    method: req.method 
  });

  res.status(statusCode).json({
    error: safeMessage,
    code: error.code || 'INTERNAL_ERROR',
    stack: isProd ? null : error.stack,
    timestamp: new Date().toISOString(),
    path: req.originalUrl,
    method: req.method,
    traceId,
  });
};
