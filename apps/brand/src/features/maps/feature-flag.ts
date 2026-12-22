/** Pages that fill the screen and hide the portal's sidebar: the map editor (`/pins/editor/<id>`). */
export const isFullScreenRoute = (pathname: string) => /^\/pins\/editor\/[^/]+/.test(pathname);
