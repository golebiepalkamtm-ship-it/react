import { useState, useCallback } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { auctionService } from "@/services/auctionService";
import { CreateAuctionRequest, Pigeon } from "@/types/auction";
import { useFileUpload } from "@/hooks/useFileUpload";

interface UseAuctionFormOptions {
  category: "pigeons" | "supplements" | "accessories";
  onSuccess?: (() => void) | undefined;
  onListingFeeRequired?: ((auctionId: string) => void) | undefined;
}

export const useAuctionForm = ({
  category,
  onSuccess,
  onListingFeeRequired,
}: UseAuctionFormOptions) => {
  const { user, profile, session } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentStep, setCurrentStep] = useState(1);

  const [formData, setFormData] = useState<Partial<CreateAuctionRequest>>({
    title: "",
    description: "",
    startingPrice:
      category === "pigeons" ? 100 : category === "supplements" ? 10 : 50,
    buyNowPrice: undefined,
    reservePrice: undefined,
    category: category.toUpperCase() as any,
    sex: "MALE",
    location: "Lubań, Polska",
    images: [],
    videos: [],
    // czas trwania aukcji
    durationDays: 7 as any,
    durationHours: 0 as any,
    pigeon:
      category === "pigeons"
        ? ({} as Partial<Pigeon>)
        : ({} as Partial<Pigeon>),
  });

  const [isBidding, setIsBidding] = useState(true);
  const [isBuyNow, setIsBuyNow] = useState(false);

  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [videoFiles, setVideoFiles] = useState<File[]>([]);
  const [documentFiles, setDocumentFiles] = useState<File[]>([]);

  const [feedback, setFeedback] = useState<{
    isOpen: boolean;
    type: "success" | "error" | "info" | "warning";
    title: string;
    message: string;
  }>({
    isOpen: false,
    type: "info",
    title: "",
    message: "",
  });

  const { uploadFiles, uploadDocumentFiles, uploadVideoFiles, isUploading } =
    useFileUpload({
      token: session?.access_token || null,
      onProgress: (msg) =>
        setFeedback((prev) => ({ ...prev, message: msg, isOpen: true })),
    });

  const validate = (): boolean => {
    if (!user || !profile) {
      setError("Musisz być zalogowany.");
      return false;
    }

    if (
      profile.role === "USER_REGISTERED" ||
      profile.role === "USER_EMAIL_VERIFIED"
    ) {
      setError("Twoje konto wymaga pełnej weryfikacji danych.");
      return false;
    }

    if (!isBidding && !isBuyNow) {
      setError("Wybierz co najmniej jedną opcję sprzedaży.");
      return false;
    }

    if (isBidding && (!formData.startingPrice || Number(formData.startingPrice) <= 0)) {
      setError("Podaj prawidłową cenę wywoławczą.");
      return false;
    }

    if (isBuyNow && (!formData.buyNowPrice || Number(formData.buyNowPrice) <= 0)) {
      setError("Podaj prawidłową cenę Kup Teraz.");
      return false;
    }

    if (category === "pigeons" && !formData.pigeon?.ringNumber) {
      setError("Podaj numer obrączki gołębia.");
      return false;
    }

    if (!formData.title?.trim()) {
      setError("Podaj tytuł aukcji.");
      return false;
    }

    return true;
  };

  const submit = async () => {
    if (!validate()) return;

    setLoading(true);
    setError(null);

    try {
      // 1. Upload Images
      const imageUrls = await uploadFiles(imageFiles, "zdjęcia");

      // 2. Upload Videos
      const videoUrls = await uploadVideoFiles(videoFiles, "filmy");

      // 3. Upload Documents (Pedigree / Rodowód - PDF or image)
      const documentUrls = await uploadDocumentFiles(
        documentFiles,
        "dokumenty",
      );

      // 4. Prepare Final Request
      const endTime = new Date();
      const days = Number(formData.durationDays ?? 7);
      const hours = Number(formData.durationHours ?? 0);
      if (!Number.isNaN(days)) endTime.setDate(endTime.getDate() + days);
      if (!Number.isNaN(hours)) endTime.setHours(endTime.getHours() + hours);

      const hasBuyNow = Boolean(
        isBuyNow && formData.buyNowPrice && Number(formData.buyNowPrice) > 0,
      );

      const request: CreateAuctionRequest = {
        title: formData.title!,
        description: formData.description || "",
        startingPrice: isBidding
          ? Number(formData.startingPrice)
          : (undefined as number | undefined),
        buyNowPrice: hasBuyNow
          ? Number(formData.buyNowPrice)
          : (undefined as number | undefined),
        category: formData.category as any,
        sex: formData.sex as any,
        location: formData.location!,
        images: imageUrls,
        videos: videoUrls,
        documents: documentUrls,
        endTime: endTime.toISOString(),
        pigeon: category === "pigeons" ? formData.pigeon || {} : {},
      };

      const created = await auctionService.createAuction(
        request,
        session?.access_token ?? "",
      );

      // Serwer zapisuje aukcję jako oczekującą na opłatę za wystawienie —
      // staje się widoczna dla licytujących dopiero po jej zaksięgowaniu.
      const needsListingFee =
        (created as { listingFeeRequired?: boolean }).listingFeeRequired ===
          true || String(created.status).toUpperCase() === "WAITING_FOR_FEE";

      if (needsListingFee) {
        setFeedback({
          isOpen: true,
          type: "info",
          title: "Aukcja zapisana",
          message:
            "Aukcja zostanie opublikowana po opłaceniu opłaty za wystawienie.",
        });
        onListingFeeRequired?.(created.id);
        window.dispatchEvent(
          new CustomEvent("listing-fee-required", {
            detail: { auctionId: created.id },
          }),
        );
      } else {
        setFeedback({
          isOpen: true,
          type: "success",
          title: "Sukces!",
          message: "Aukcja została utworzona pomyślnie.",
        });
      }
      onSuccess?.();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Wystąpił błąd podczas tworzenia aukcji.";
      setError(msg);
      setFeedback({
        isOpen: true,
        type: "error",
        title: "Błąd",
        message: msg,
      });
    } finally {
      setLoading(false);
    }
  };

  return {
    formData,
    setFormData,
    isBidding,
    setIsBidding,
    isBuyNow,
    setIsBuyNow,
    imageFiles,
    setImageFiles,
    videoFiles,
    setVideoFiles,
    documentFiles,
    setDocumentFiles,
    currentStep,
    setCurrentStep,
    loading: loading || isUploading,
    error,
    setError,
    feedback,
    setFeedback,
    submit,
  };
};
