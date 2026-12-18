import { Suspense } from "react";
import { DecodeView } from "@/components/decode-view";

async function DecodeFromQuery({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const tx = params.tx;
  const initialQuery = typeof tx === "string" ? tx : "";
  return <DecodeView initialQuery={initialQuery} />;
}

export default function DecodePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<div className="mx-auto w-full max-w-[760px] px-5 py-8 text-sm text-silver sm:px-8">Decode</div>}>
      <DecodeFromQuery searchParams={searchParams} />
    </Suspense>
  );
}
