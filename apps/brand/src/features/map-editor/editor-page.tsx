"use client";

import { Map as MapIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import toast from "react-hot-toast";

import { CenteredSpinner } from "@wadzzo/ui/patterns/spinner";
import { buttonVariants } from "@wadzzo/ui/poster/button";
import { EmptyState } from "@wadzzo/ui/poster/empty-state";

import { getPortalLandingRoute } from "~/components/shell/access-rules";
import { api } from "~/utils/api";

import { readCrashCopy } from "./state/autosave";
import { useEditor } from "./state/editor-store";

// The editor (mapbox-gl, drawing tools, panels) loads only on this route (docs/map-editor §9).
const Editor = dynamic(() => import("./editor").then((m) => m.Editor), {
  ssr: false,
  loading: () => <CenteredSpinner className="h-dvh" label="Opening the editor" />,
});

/** /pins/editor/[mapId]: loads the map's draft into the editor store, then opens the editor. */
export default function EditorPage({ mapId }: { mapId: string }) {
  const map = api.maps.custom.get.useQuery(
    { id: mapId },
    { refetchOnWindowFocus: false, staleTime: Infinity, retry: false },
  );
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const data = map.data;
    if (!data || ready) return;
    let cancelled = false;
    void (async () => {
      const store = useEditor.getState();
      store.init({ mapId: data.id, doc: data.draft, rev: data.draftRev });
      const copy = await readCrashCopy(data.id, data.draftRev, new Date(data.draftUpdatedAt));
      if (cancelled) return;
      if (copy) {
        // Applied as a change, so it is saved like any other edit (and can be undone).
        useEditor.getState().apply((d) => {
          Object.assign(d, copy.doc);
        });
        toast.success("Restored changes that weren't saved last time");
      }
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [map.data, ready]);

  if (map.error)
    return (
      <Centered>
        <EmptyState
          icon={MapIcon}
          title="Map not found"
          description={map.error.message}
          action={<BackToMaps />}
        />
      </Centered>
    );
  if (!map.data || !ready) return <CenteredSpinner className="h-dvh" label="Loading the map" />;
  return <Editor map={map.data} />;
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto flex h-dvh max-w-lg items-center px-4">{children}</div>;
}

function BackToMaps() {
  const admin = api.wallet.admin.checkAdmin.useQuery(undefined, { enabled: false });
  const creator = api.fan.creator.meCreator.useQuery(undefined, { enabled: false });
  const c = creator.data;
  const approved = Boolean(c?.aprovalSend && c?.approved === true && c?.onThisPlatform);
  const href = getPortalLandingRoute({ isAdmin: Boolean(admin.data), isApprovedCreator: approved });
  return (
    <Link href={href} className={buttonVariants({ variant: "outline" })}>
      Back to the map
    </Link>
  );
}
