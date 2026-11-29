/** Whether the editor route is the full-screen one (`/pins/editor/<id>`), which hides the shell. */
export const isMapEditorRoute = (pathname: string) => /^\/pins\/editor\/[^/]+/.test(pathname);
