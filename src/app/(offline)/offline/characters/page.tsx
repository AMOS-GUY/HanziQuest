import { Suspense } from "react";
import { OfflineLibrary } from "@/components/offline/offline-library";

export default function OfflineCharactersPage() {
  return (
    <Suspense fallback={null}>
      <OfflineLibrary />
    </Suspense>
  );
}
