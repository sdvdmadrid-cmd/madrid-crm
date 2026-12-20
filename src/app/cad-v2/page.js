import StudioV2App from "@/components/studio-v2/StudioV2App";

export default async function CadV2Page({ searchParams }) {
  const sp = await searchParams;
  const initialDrawingId = typeof sp?.drawingId === "string" ? sp.drawingId : null;
  return <StudioV2App initialDrawingId={initialDrawingId} />;
}
