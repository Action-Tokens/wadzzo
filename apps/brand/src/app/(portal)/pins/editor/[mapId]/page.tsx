import EditorPage from "~/features/map-editor/editor-page";

export const metadata = { title: "Map editor" };

export default async function Page({ params }: { params: Promise<{ mapId: string }> }) {
  const { mapId } = await params;
  return <EditorPage mapId={mapId} />;
}
