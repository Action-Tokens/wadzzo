"use client";

import { ChevronDown, Hexagon, Plus, Puzzle, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Marker, type MapRef } from "react-map-gl/mapbox";
import { useShallow } from "zustand/react/shallow";

import { BaseMap, WORLD_VIEW } from "~/components/map-kit/base-map";
import { DrawTool } from "~/components/map-kit/draw-tool";
import {
  moveArea,
  toMapboxFeature,
  type DrawShape,
  type StoredFeature,
} from "@wadzzo/geo/map-geometry";
import { Layer, Source } from "react-map-gl/mapbox";
import { HotspotLayer } from "~/components/map-kit/hotspot-layer";
import { PinLayer } from "~/components/map-kit/pin-layer";
import { SearchedPlaceMarker } from "~/components/map-kit/searched-place-marker";
import { NearbyLocationsPanel } from "~/components/map/nearby-locations-panel";
import CopyCutPinModal from "~/components/modals/copy-cut-pin-modal";
import HotspotDetailModal from "~/components/modals/hotspot-details-modal";
import PinDetailAndActionsModal from "~/components/modals/pin-detail-modal";
import { cn } from "@wadzzo/ui/lib/cn";
import { Button } from "@wadzzo/ui/poster/button";
import { AgentChat } from "~/features/agent/agent-chat";
import { AgentMapLayer } from "~/features/agent/agent-map";
import { useMapPick } from "~/features/agent/map-pick";
import { onSelectedLayer, REGULAR, useSelectedLayer } from "~/features/pins/layers/selected-layer";
import { drawNoteAt } from "~/components/map-kit/draw-notes";
import { useLayerDesigns } from "~/features/maps/use-layer-designs";
import {
  type DropCount,
  MapsLayersButton,
  MapsLayersPanel,
  useMapsPanelOpen,
} from "~/features/maps/maps-layers-panel";
import { FormCardProvider, type ActingBrand } from "~/ui/form-card";
import { useCopyCutModalStore } from "~/store/copy-cut-modal-store";
import { useHotspotDraft } from "~/store/hotspot-draft";
import {
  useMapInteractionStore,
  useNearbyPinsStore,
  usePinsMapViewStore,
  type PinOnMap,
} from "~/store/map-stores";
import toast from "react-hot-toast";

import { api } from "~/utils/api";

import EditHotspotPage from "./edit-hotspot-page";
import EditPinPage from "./edit-pin-page";
import { HuntMaker } from "~/features/hunts/hunt-maker";
import { HuntsCard } from "~/features/hunts/hunts-card";
import { huntsOnMap } from "~/features/hunts/hunts-on-map";
import { HuntBrandContext } from "~/features/hunts/hunt-brand";
import { HuntsOnMapLayer } from "~/features/hunts/hunts-on-map-layer";
import {
  fitHunt,
  HuntMakerLayers,
  HuntMakerToolbar,
  HuntPickedBar,
  type Padding,
} from "~/features/hunts/maker-map";
import { useHuntMaker } from "~/features/hunts/maker-store";
import { isLocked, tapHuntMap, useMakerTool } from "~/features/hunts/maker-tool";

import { useMapFormCard, type MapFormCard } from "./map-form-card";
import { MapSearch } from "./map-search";
import NewHotspotPage from "./new-hotspot-page";
import NewPinPage from "./new-pin-page";
import { templateArea } from "./templates/mapping";
import { TemplatePicker, type TemplateRow } from "./templates/template-picker";

/**
 * Pins › Map (Mapbox). Your pins and hotspot areas; click the map to start a
 * pin there, draw an area to start a hotspot (both open as a floating card; the full pages are
 * still there). Copied/cut pins paste where you click. Pins in
 * view are listed on the right (desktop).
 *
 * Map layers (docs/layers): with a layer picked on the toolbar the map shows only that layer's
 * pins and hotspots, and new ones are made in it. No layer is the regular map.
 */
/**
 * The buttons floating over the map: solid. The outline button is see-through in dark mode
 * (`dark:bg-input/30`), which lets the map show through them.
 */
const TOOLBAR_BUTTON = "bg-card hover:bg-accent dark:bg-card dark:hover:bg-accent shadow-sm";

/** With several brands picked, a hunt (made for one brand) can't be started. */
const ONE_BRAND_HUNTS = "Hunts are made for one brand. Choose just one in the menu first.";

/** Room around a hunt framed beside its card (desktop): the card on the left, the bars above and below. */
const HUNT_ROOM: Padding = { top: 130, bottom: 110, left: 440, right: 70 };

export default function MapView({
  toolbarEnd,
  brand,
  brands: several,
}: {
  toolbarEnd?: ReactNode;
  /**
   * The brand an admin is acting for (Admin › All maps): its pins, hotspots and layers,
   * and everything made here is made for it. Undefined: the signed-in brand's own map.
   * Remount (key) per brand.
   */
  brand?: ActingBrand;
  /**
   * Every brand an admin has picked, when it is more than one (`brand` is the first): the map
   * shows all their pins, hotspots and hunts, and a new pin or hotspot is made once for each.
   * Layers and new hunts belong to one brand, so they are off.
   */
  brands?: ActingBrand[];
}) {
  const router = useRouter();
  // Where this map lives, for tidying the URL after a deep link.
  const home = brand ? "/admin/maps" : "/pins";
  const map = useRef<MapRef>(null);
  const [showExpired, setShowExpired] = useState(false);
  const search = useSearchParams();
  const [drawing, setDrawing] = useState(false);
  const [drawShape, setDrawShape] = useState<DrawShape>("polygon");

  // /pins?draw=1[&shape=circle] opens straight into drawing (from "Redraw"):
  // switch modes during render, then drop the flag from the URL.
  // `&template=<id>` (a hotspot template without an area) carries on to its form once drawn.
  const drawParam = search?.get("draw") === "1" ? (search.get("shape") ?? "") : null;
  const [seenDraw, setSeenDraw] = useState<string | null>(null);
  const [drawTemplateId, setDrawTemplateId] = useState<string | null>(null);
  if (drawParam !== seenDraw) {
    setSeenDraw(drawParam);
    if (drawParam !== null) {
      if (drawParam === "polygon" || drawParam === "rectangle" || drawParam === "circle")
        setDrawShape(drawParam);
      setDrawTemplateId(search?.get("template") ?? null);
      setDrawing(true);
    }
  }
  useEffect(() => {
    if (search?.get("draw") === "1") router.replace(home, { scroll: false });
  }, [search, router, home]);
  // ?new=pin / ?new=hotspot[&template=<id>] opens that form (from Admin › Pin management and
  // Templates; the hotspot's area is the template's).
  useEffect(() => {
    const what = search?.get("new");
    if (what !== "pin" && what !== "hotspot") return;
    const template = search?.get("template") ?? undefined;
    useMapFormCard.getState().open({ kind: what === "pin" ? "newPin" : "newHotspot", template });
    router.replace(home, { scroll: false });
  }, [search, router, home]);
  const [hotspotId, setHotspotId] = useState<string | null>(null);
  /** A template being placed: the next map click drops it there. */
  const [placing, setPlacing] = useState<TemplateRow | null>(null);
  const placingArea = placing?.formType === "HOTSPOT" ? templateArea(placing.data) : null;

  // Map layers (docs/layers): the layer picked on the toolbar, or null for the regular map.
  const selectedLayer = useSelectedLayer((s) => s.id);
  // Other layers switched on with their eye, shown alongside (what's made still goes in the
  // selected one).
  const shownLayers = useSelectedLayer((s) => s.shown);
  // The picked layer's own eye switched off (its drops hidden; new ones still go in it).
  const pickedHidden = useSelectedLayer((s) => s.pickedHidden);
  // The map's look (docs/layers, layer designs): the last designed layer turned on, else the
  // base look; the other designed layers on add their drawings.
  const designs = useLayerDesigns(brand?.id, !several);
  const showLayer = useCallback(
    (layerId: string | null | undefined) =>
      Boolean(several) || onSelectedLayer(layerId, selectedLayer, shownLayers, pickedHidden),
    [several, selectedLayer, shownLayers, pickedHidden],
  );
  // The Layers panel (left of the map).
  const mapsPanel = useMapsPanelOpen();
  // The pin or hotspot form open as a floating card, and the spot last clicked for it.
  const formCard = useMapFormCard((s) => s.card);
  const cardAt = useMapFormCard((s) => s.at);
  // A hunt open in its card (docs/hunts): its spots are placed on this map, and the map's own
  // clicks (a new pin, a hotspot's details) wait until it closes.
  const huntOpen = formCard?.kind === "hunt";
  const huntReady = useHuntMaker((s) => huntOpen && s.page !== null);
  const huntLocked = useHuntMaker((s) => isLocked(s.meta.status));
  const huntTool = useMakerTool((s) => s.tool);
  const framedHunt = useRef<string | null>(null);
  // The map has loaded (before that, moving it does nothing).
  const [mapLoaded, setMapLoaded] = useState(false);

  // Coming back from /pins/new (or anywhere) restores the camera and the
  // searched place instead of re-fitting all the pins. Read once: the view is
  // saved on every move, and subscribing would re-render the map each time.
  // Not for an admin acting for a brand: each brand's map opens framed on its own pins.
  const [savedView] = useState(() => (brand ? null : usePinsMapViewStore.getState().view));
  const saveView = usePinsMapViewStore((s) => s.setView);
  const place = usePinsMapViewStore((s) => s.place);
  const setPlace = usePinsMapViewStore((s) => s.setPlace);

  const { setPosition, openPinDetailModal, isPinCopied, isPinCut, setIsAutoCollect } =
    useMapInteractionStore();
  const { myPins, setMyPins, filterNearbyPins } = useNearbyPinsStore();
  const openCopyCut = useCopyCutModalStore((s) => s.setIsOpen);
  const utils = api.useUtils();
  // The map carries only what it needs to draw a pin; the whole pin is fetched when it is opened.
  const selectPin = useCallback(
    (pin: PinOnMap) => {
      const loading = toast.loading("Opening pin…");
      utils.maps.pin.getPinDetail
        .fetch({ id: pin.id })
        .then((full) => {
          openPinDetailModal(full);
          setIsAutoCollect(full.autoCollect);
        })
        .catch((e: unknown) =>
          toast.error(e instanceof Error ? e.message : "Couldn't open that pin"),
        )
        .finally(() => toast.dismiss(loading));
    },
    [utils, openPinDetailModal, setIsAutoCollect],
  );
  const setDraft = useHotspotDraft((s) => s.set);

  // The signed-in brand's own, or (an admin acting for a brand) that brand's.
  const myPinsQuery = api.maps.pin.getMyPins.useQuery({ showExpired }, { enabled: !brand });
  // (Several brands: all of theirs.)
  const brandIds = useMemo(() => several?.map((b) => b.id), [several]);
  const brandPinsQuery = api.maps.pin.getCreatorPins.useQuery(
    { creator_id: brandIds ?? brand?.id ?? "", showExpired },
    { enabled: Boolean(brand) },
  );
  const pins = brand ? brandPinsQuery : myPinsQuery;
  const myHotspots = api.maps.pin.myHotspots.useQuery(undefined, { enabled: !brand });
  const brandHotspots = api.maps.pin.getCreatorHotspots.useQuery(
    { creatorId: brandIds ?? brand?.id ?? "" },
    { enabled: Boolean(brand) },
  );
  const hotspots = brand ? brandHotspots : myHotspots;
  // Drops per layer (REGULAR: no layer) for the Maps & layers panel: what this map has loaded,
  // so the numbers follow "Show expired". A pin is a location group (as the layer counts are).
  const dropCounts = useMemo(() => {
    if (!pins.data) return undefined;
    const m = new Map<string, DropCount>();
    const of = (key: string) => {
      let c = m.get(key);
      if (!c) m.set(key, (c = { pins: 0, hotspots: 0 }));
      return c;
    };
    const seen = new Set<string>();
    for (const p of pins.data) {
      const g = p.locationGroup;
      if (!g || seen.has(g.id)) continue;
      seen.add(g.id);
      of(g.layerId ?? REGULAR).pins++;
    }
    for (const h of hotspots.data ?? []) of(h.layerId ?? REGULAR).hotspots++;
    return m;
  }, [pins.data, hotspots.data]);
  const shownHotspots = useMemo(
    () => hotspots.data?.filter((h) => showLayer(h.layerId)),
    [hotspots.data, showLayer],
  );
  // The open hunt's own spots are drawn by the hunt (and can move there): not twice.
  const huntSpotIds = useHuntMaker(
    useShallow((s) =>
      s.page !== null && formCard?.kind === "hunt"
        ? s.draft.spots.flatMap((x) => (x.id ? [x.id] : []))
        : [],
    ),
  );
  // Every other saved hunt, drawn as its puzzle pieces and line (docs/hunts).
  const huntList = api.maps.hunt.list.useQuery(
    brandIds ? { creatorIds: brandIds } : brand?.id ? { creatorId: brand.id } : undefined,
  );
  const openHuntId = useHuntMaker((s) =>
    s.page !== null && formCard?.kind === "hunt" ? (s.meta.id ?? null) : null,
  );
  // Several brands: the open hunt is worked on as its own brand.
  const huntCardId = formCard?.kind === "hunt" ? formCard.id : null;
  const huntBrand = several
    ? (several.find((b) => b.id === huntList.data?.find((h) => h.id === huntCardId)?.creatorId) ??
      brand)
    : brand;
  const shownHunts = useMemo(
    () => huntsOnMap(huntList.data ?? [], openHuntId),
    [huntList.data, openHuntId],
  );
  // The picked layer's pins (or the regular ones); a hunt's spots are drawn by the hunt.
  const shownPins = useMemo(() => {
    const skip = new Set([...huntSpotIds, ...shownHunts.spotPins]);
    return myPins.filter(
      (p) =>
        showLayer(p.locationGroup?.layerId) && !(p.locationGroup && skip.has(p.locationGroup.id)),
    );
  }, [myPins, showLayer, huntSpotIds, shownHunts]);
  // Leaving the map closes the form card. While the map is here, Edit in
  // the pin and hotspot details opens the card instead of the edit page.
  useEffect(() => {
    useMapFormCard.getState().setHosted(true);
    return () => {
      useMapFormCard.getState().close();
      useMapFormCard.getState().setHosted(false);
    };
  }, []);
  const actingId = brand?.id;
  // Acting for a brand: start on its regular map, without the last brand's pins, and leave
  // no other brand's layer picked behind (the layer choice is shared with the brand's own map).
  useEffect(() => {
    if (!actingId) return;
    useSelectedLayer.getState().reset();
    useNearbyPinsStore.getState().setMyPins([]);
    return () => useSelectedLayer.getState().reset();
  }, [actingId]);

  // /pins?hotspot=<id> opens that hotspot and frames its area.
  const linkedHotspot = search?.get("hotspot");
  useEffect(() => {
    if (!linkedHotspot || !hotspots.data) return;
    const h = hotspots.data.find((x) => x.id === linkedHotspot);
    const ring =
      h &&
      toMapboxFeature(h.geoJson as Parameters<typeof toMapboxFeature>[0])?.geometry.coordinates[0];
    if (ring?.length) {
      const lngs = ring.map((p) => p[0]!);
      const lats = ring.map((p) => p[1]!);
      map.current?.fitBounds(
        [
          [Math.min(...lngs), Math.min(...lats)],
          [Math.max(...lngs), Math.max(...lats)],
        ],
        { padding: 120, maxZoom: 17, duration: 0 },
      );
    }
  }, [linkedHotspot, hotspots.data]);
  // …and opens its details once the hotspots have loaded.
  const [seenLink, setSeenLink] = useState<string | null>(null);
  if (linkedHotspot && hotspots.data && seenLink !== linkedHotspot) {
    setSeenLink(linkedHotspot);
    if (hotspots.data.some((x) => x.id === linkedHotspot)) setHotspotId(linkedHotspot);
  }
  useEffect(() => {
    if (pins.data) setMyPins(pins.data);
  }, [pins.data, setMyPins]);

  const refreshInView = useCallback(() => {
    const b = map.current?.getBounds();
    if (b)
      filterNearbyPins(
        {
          north: b.getNorth(),
          south: b.getSouth(),
          east: b.getEast(),
          west: b.getWest(),
        },
        "my",
      );
  }, [filterNearbyPins]);
  useEffect(refreshInView, [myPins, refreshInView]);

  // Start near the brand's pins, else near the browser's location. Not when the map has
  // already been moved before the pins arrived: on a slow connection that would yank the map away.
  const centred = useRef(false);
  const moved = useRef(false);
  useEffect(() => {
    if (centred.current || !pins.data || !hotspots.data || !map.current) return;
    centred.current = true;
    if (search?.get("hotspot")) return; // the deep link frames its own area
    if (savedView) return; // the brand was already looking somewhere
    if (moved.current) return;
    // Every pin plus every hotspot corner.
    const points = [
      ...pins.data.map((p) => [p.longitude, p.latitude] as const),
      ...hotspots.data.flatMap(
        (h) =>
          toMapboxFeature(
            h.geoJson as Parameters<typeof toMapboxFeature>[0],
          )?.geometry.coordinates[0]?.map(([lng, lat]) => [lng!, lat!] as const) ?? [],
      ),
    ];
    if (points.length) {
      const lngs = points.map((p) => p[0]);
      const lats = points.map((p) => p[1]);
      map.current.fitBounds(
        [
          [Math.min(...lngs), Math.min(...lats)],
          [Math.max(...lngs), Math.max(...lats)],
        ],
        { padding: 80, maxZoom: 15, duration: 0 },
      );
    } else {
      navigator.geolocation?.getCurrentPosition((pos) =>
        map.current?.flyTo({
          center: [pos.coords.longitude, pos.coords.latitude],
          zoom: 12,
          duration: 800,
        }),
      );
    }
  }, [pins.data, hotspots.data, search, savedView]);

  // /pins?hunts=1 opens the Hunts card and /pins?hunt=<id|new> a hunt (old /pins/hunts links
  // land here). Read once, as the map opens: the address changes with the card after that.
  const [linkedHuntCard] = useState<MapFormCard | null>(() => {
    if (brand || typeof window === "undefined") return null;
    const q = new URLSearchParams(window.location.search);
    const id = q.get("hunt");
    if (id) return { kind: "hunt", id: id === "new" ? null : id };
    return q.get("hunts") === "1" ? { kind: "hunts" } : null;
  });
  useEffect(() => {
    if (linkedHuntCard) useMapFormCard.getState().open(linkedHuntCard);
  }, [linkedHuntCard]);
  // The address follows the hunt card, so a reload opens it again. Put back to /pins only when
  // a hunt card that set it closes (never while the map is still opening its link).
  const huntInUrl = useRef(false);
  useEffect(() => {
    if (brand) return;
    const url =
      formCard?.kind === "hunts"
        ? "/pins?hunts=1"
        : formCard?.kind === "hunt"
          ? `/pins?hunt=${formCard.id ?? "new"}`
          : null;
    if (!url) {
      if (huntInUrl.current) window.history.replaceState(null, "", "/pins");
      huntInUrl.current = false;
      return;
    }
    huntInUrl.current = true;
    // A new hunt that has been saved already has its own address (set by the maker).
    const shown = new URLSearchParams(window.location.search).get("hunt");
    if (formCard?.kind === "hunt" && !formCard.id && shown && shown !== "new") return;
    if (`${window.location.pathname}${window.location.search}` !== url)
      window.history.replaceState(null, "", url);
  }, [formCard, brand]);

  // An opened hunt is framed once, beside its card.
  const huntPage = useHuntMaker((s) => (huntOpen ? s.page : null));
  useEffect(() => {
    if (!huntPage || !mapLoaded || framedHunt.current === huntPage) return;
    framedHunt.current = huntPage;
    const wide = window.matchMedia("(min-width: 1024px)").matches;
    fitHunt(map.current, wide ? HUNT_ROOM : { top: 120, bottom: 60, left: 40, right: 40 });
  }, [huntPage, mapLoaded]);

  const flyTo = (c: { lat: number; lng: number }, zoom = 15) => {
    moved.current = true;
    map.current?.flyTo({ center: [c.lng, c.lat], zoom, duration: 700 });
  };

  const dropTemplate = (t: TemplateRow, at: { lat: number; lng: number } | null) => {
    setPlacing(null);
    if (t.formType === "PIN") {
      router.push(
        at
          ? `/pins/new?template=${t.id}&lat=${at.lat.toFixed(6)}&lng=${at.lng.toFixed(6)}`
          : `/pins/new?template=${t.id}`,
      );
      return;
    }
    const area = templateArea(t.data);
    if (!area) return;
    // The saved area, or the same area moved so its centre is where the brand clicked.
    setDraft(at ? moveArea(area.feature, at) : area.feature, area.shape);
    router.push(`/pins/hotspots/new?template=${t.id}`);
  };

  const pickTemplate = (t: TemplateRow) => {
    if (t.formType === "HOTSPOT" && !templateArea(t.data)) {
      // No saved area: draw one, then the form opens with the template.
      setDrawTemplateId(t.id);
      setDrawing(true);
      return;
    }
    setPlacing(t);
    const area = t.formType === "HOTSPOT" ? templateArea(t.data) : null;
    const spot = t.formType === "PIN" ? t.data.location : null;
    // Show where its saved spot or area is, without losing much context.
    if (area) {
      const ring = toMapboxFeature(area.feature)?.geometry.coordinates[0];
      if (ring?.length)
        map.current?.fitBounds(
          [
            [Math.min(...ring.map((p) => p[0]!)), Math.min(...ring.map((p) => p[1]!))],
            [Math.max(...ring.map((p) => p[0]!)), Math.max(...ring.map((p) => p[1]!))],
          ],
          { padding: 120, maxZoom: 16, duration: 700 },
        );
    } else if (spot) flyTo(spot, Math.max(14, map.current?.getZoom() ?? 14));
  };

  // Esc stops placing a template.
  useEffect(() => {
    if (!placing) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPlacing(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [placing]);

  const onMapClick = (lat: number, lng: number) => {
    if (drawing) return;
    // The assistant asked the brand to tap the map: the tap is for it (docs/assistant).
    if (useMapPick.getState().active) return useMapPick.getState().add({ lat, lng });
    // The hunt card: the click is for the hunt (or, on the list, for nothing).
    if (formCard?.kind === "hunt") return tapHuntMap({ lat, lng });
    if (formCard?.kind === "hunts") return;
    if (placing) {
      dropTemplate(placing, { lat, lng });
      return;
    }
    if (isPinCopied || isPinCut) {
      setPosition({ lat, lng });
      openCopyCut(true);
      return;
    }
    // A pin card open: the click says where the pin goes. Otherwise a new pin here.
    const card = useMapFormCard.getState();
    if (card.card?.kind === "newPin" || card.card?.kind === "editPin") card.moveTo({ lat, lng });
    else if (!card.card) card.open({ kind: "newPin" }, { lat, lng });
  };

  const onDrawn = useCallback(
    (feature: StoredFeature, shape: DrawShape) => {
      setDraft(feature, shape);
      setDrawing(false);
      // A template carries on to its page; otherwise (and for an admin) the form opens as a card.
      if (brand)
        useMapFormCard
          .getState()
          .open({ kind: "newHotspot", template: drawTemplateId ?? undefined });
      else if (drawTemplateId) router.push(`/pins/hotspots/new?template=${drawTemplateId}`);
      else useMapFormCard.getState().open({ kind: "newHotspot" });
    },
    [router, setDraft, drawTemplateId, brand],
  );

  return (
    <HuntBrandContext.Provider value={huntBrand}>
      <div className="relative size-full">
        <BaseMap
          ref={map}
          controlsPosition="bottom-left"
          locate
          // The toolbar's Map menu replaces the Layers button: no map types or Terrain switch here.
          typePicker={false}
          styleReady={!designs.loading}
          customMap={designs.look}
          overlays={designs.overlays}
          initialViewState={savedView ?? WORLD_VIEW}
          onClick={(e) => {
            // A click on a hotspot area opens that hotspot (HotspotLayer handles
            // it) — it must not also start a new pin underneath.
            const m = map.current;
            if (huntOpen) {
              // A spot, line dot or drawing sits on the map: a click on one is not on the ground.
              const target = e.originalEvent.target as Element | null;
              if (!target?.closest?.(".mapboxgl-marker")) onMapClick(e.lngLat.lat, e.lngLat.lng);
              return;
            }
            if (
              !drawing &&
              !placing &&
              m?.getLayer("hotspot-fill") &&
              m.queryRenderedFeatures(e.point, { layers: ["hotspot-fill"] }).length
            )
              return;
            // A drawing with a note on a custom map shows the note (DrawNotes handles it).
            if (!drawing && !placing && m && drawNoteAt(m.getMap(), e.point)) return;
            onMapClick(e.lngLat.lat, e.lngLat.lng);
          }}
          onMoveStart={(e) => {
            // A drag, scroll or pinch by the brand.
            if ((e as { originalEvent?: unknown }).originalEvent) moved.current = true;
          }}
          onMoveEnd={(e) => {
            refreshInView();
            const v = e.viewState;
            // The brand's own map remembers where it was; an admin's view of a brand doesn't.
            if (!brand)
              saveView({
                longitude: v.longitude,
                latitude: v.latitude,
                zoom: v.zoom,
                pitch: v.pitch,
                bearing: v.bearing,
              });
          }}
          onLoad={() => {
            refreshInView();
            setMapLoaded(true);
          }}
          cursor={
            drawing || (huntReady && !huntLocked && huntTool !== "move")
              ? "crosshair"
              : placing || isPinCopied || isPinCut
                ? "copy"
                : "pointer"
          }
        >
          {shownHotspots && (
            <HotspotLayer
              hotspots={shownHotspots}
              onSelect={drawing || placing || huntOpen ? undefined : setHotspotId}
            />
          )}
          {placingArea && (
            <Source
              id="template-area"
              type="geojson"
              data={
                toMapboxFeature(placingArea.feature) ?? { type: "FeatureCollection", features: [] }
              }
            >
              <Layer
                id="template-area-fill"
                type="fill"
                paint={{ "fill-color": "#22c55e", "fill-opacity": 0.12 }}
              />
              <Layer
                id="template-area-line"
                type="line"
                paint={{ "line-color": "#16a34a", "line-width": 2, "line-dasharray": [2, 1] }}
              />
            </Source>
          )}
          {!drawing && (
            <PinLayer
              pins={shownPins}
              // Making a hunt: a pin is a place to put a spot, not a pin to open.
              onSelect={
                huntOpen ? (p) => tapHuntMap({ lat: p.latitude, lng: p.longitude }) : selectPin
              }
            />
          )}
          {!drawing && <HuntsOnMapLayer shown={shownHunts} tappable={!huntOpen} brands={several} />}
          {huntReady && <HuntMakerLayers locked={huntLocked} />}
          {/* Where the pin in the card goes (the spot last clicked). */}
          {!drawing && formCard && cardAt && (
            <Marker latitude={cardAt.lat} longitude={cardAt.lng} anchor="bottom">
              <span
                aria-hidden
                className="bg-primary border-background block size-5 rounded-full border-[3px] shadow-lg ring-2 ring-black/20"
              />
            </Marker>
          )}
          {!drawing && place && (
            <SearchedPlaceMarker
              place={place}
              onClear={() => setPlace(null)}
              // Making a hunt: the place can take the start or the next spot, never a new pin
              // (that would close the hunt).
              onDrop={
                !huntOpen
                  ? (p) =>
                      useMapFormCard.getState().open({ kind: "newPin" }, { lat: p.lat, lng: p.lng })
                  : huntReady && !huntLocked && huntTool === "spot"
                    ? (p) => tapHuntMap({ lat: p.lat, lng: p.lng })
                    : undefined
              }
              dropLabel={huntOpen ? "Spot here" : undefined}
            />
          )}
          {!drawing && <AgentMapLayer />}
          {drawing && (
            <DrawTool
              initialShape={drawShape}
              onDone={onDrawn}
              onCancel={() => {
                setDrawing(false);
                setDrawTemplateId(null);
              }}
            />
          )}
        </BaseMap>

        {/* Toolbar */}
        {!drawing && !placing && (
          <div
            className={cn(
              // One row on a desktop (the search box gives up width first), so the "In view"
              // panel below always clears it.
              "pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap items-start gap-2 lg:inset-x-4 lg:top-4 lg:flex-nowrap",
              // A form card takes the left side: the toolbar moves over.
              formCard && "lg:left-[calc(380px+2rem)]",
            )}
          >
            {/* Search shows open on first load, then folds into its button; "Expired" lives at the end of the box. */}
            <MapSearch
              className="pointer-events-auto"
              initialQuery={place?.name}
              onSelect={(p) => {
                setPlace(p);
                flyTo(p, 14);
              }}
              onClear={() => setPlace(null)}
              showExpired={showExpired}
              onShowExpired={setShowExpired}
            />
            <div className="pointer-events-auto ml-auto flex shrink-0 items-center gap-2">
              {toolbarEnd}
              {!several && (
                <MapsLayersButton
                  creatorId={brand?.id}
                  open={mapsPanel.open}
                  onToggle={() => mapsPanel.setOpen(!mapsPanel.open)}
                  className={TOOLBAR_BUTTON}
                />
              )}
              {/* With a form card open the create buttons step aside: only search and Layers
                stay beside the card. */}
              {!formCard && (
                <>
                  <Button
                    variant="outline"
                    className={TOOLBAR_BUTTON}
                    title="Draw a hotspot area on the map"
                    onClick={() => {
                      setDrawTemplateId(null);
                      setDrawing(true);
                    }}
                  >
                    <Hexagon /> Hotspot
                  </Button>
                  {/* The brand's hunts: an admin acting for a brand makes them for it. */}
                  <Button
                    variant="outline"
                    className={cn(TOOLBAR_BUTTON, several && "text-muted-foreground")}
                    title={several ? ONE_BRAND_HUNTS : "Make a treasure hunt, or open one"}
                    aria-disabled={Boolean(several)}
                    onClick={() =>
                      several
                        ? toast(ONE_BRAND_HUNTS, { id: "one-brand-hunts" })
                        : useMapFormCard.getState().open({ kind: "hunts" })
                    }
                  >
                    <Puzzle /> Hunt
                  </Button>
                  {/* New pin, and its ▾ for starting from a template (the signed-in brand's own:
                    not offered when acting for a brand). */}
                  <div className="flex shadow-sm">
                    <Button
                      className={cn(!brand && "rounded-r-none")}
                      onClick={() => useMapFormCard.getState().open({ kind: "newPin" })}
                    >
                      <Plus /> New pin
                    </Button>
                    {!brand && (
                      <TemplatePicker
                        align="end"
                        onPick={pickTemplate}
                        trigger={
                          <Button
                            className="border-primary-foreground/30 rounded-l-none border-l px-2.5"
                            aria-label="Pin templates"
                            title="Start from a template"
                          >
                            <ChevronDown />
                          </Button>
                        }
                      />
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Placing a template */}
        {placing && !drawing && (
          <div className="absolute inset-x-3 top-3 z-20 flex justify-center lg:top-4">
            <div className="bg-card border-foreground/10 flex w-full max-w-lg flex-wrap items-center gap-2 rounded-[1.2rem] border-2 p-3 shadow-lg">
              <p className="min-w-0 flex-1 text-sm">
                <span className="font-hud font-semibold">{placing.name}</span>
                <span className="text-muted-foreground block text-xs">
                  {placing.formType === "PIN"
                    ? "Click the map to drop it there"
                    : "Click the map to move the area there (same size and shape)"}
                </span>
              </p>
              {(placing.formType === "PIN" ? placing.data.location : placingArea) && (
                <Button size="sm" onClick={() => dropTemplate(placing, null)}>
                  {placing.formType === "PIN" ? "Drop at saved spot" : "Use saved area"}
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setPlacing(null)}>
                <X /> Cancel
              </Button>
            </div>
          </div>
        )}

        {/* Maps & layers: docked on the left; a form card or drawing takes its place */}
        {!several && (!mapsPanel.wide || (!drawing && !formCard && !placing)) && (
          <div
            className={cn(
              mapsPanel.wide &&
                "pointer-events-none absolute top-20 left-4 z-10 flex max-h-[calc(100%-13rem)]",
            )}
          >
            <MapsLayersPanel
              counts={dropCounts}
              wide={mapsPanel.wide}
              open={mapsPanel.open}
              creatorId={brand?.id}
              onClose={() => mapsPanel.setOpen(false)}
            />
          </div>
        )}

        {/* A pin or hotspot form as a floating card (left) */}
        {formCard && !drawing && (
          <>
            {(formCard.kind === "newPin" || formCard.kind === "editPin") && (
              <div className="bg-primary font-hud text-primary-foreground pointer-events-none absolute bottom-6 left-1/2 z-10 hidden -translate-x-1/2 rounded-full px-4 py-1.5 text-xs font-semibold shadow-lg lg:block">
                {formCard.kind === "newPin" && !cardAt
                  ? "Click the map where the pin goes"
                  : "Click the map to move the pin"}
              </div>
            )}
            <div className="absolute inset-x-3 bottom-3 z-20 flex max-h-[62%] lg:inset-x-auto lg:top-4 lg:bottom-4 lg:left-4 lg:max-h-none">
              <MapFormCardHost
                card={formCard}
                at={cardAt}
                layerId={several ? null : selectedLayer}
                brand={brand}
                brands={several}
              />
            </div>
          </>
        )}
        {/* The hunt's tools (top) and what to do next (bottom), beside its card */}
        {huntReady && !huntLocked && (
          <div className="pointer-events-none absolute inset-x-3 top-16 z-10 hidden sm:flex lg:top-[4.5rem] lg:right-4 lg:left-[calc(380px+2rem)]">
            <HuntMakerToolbar className="pointer-events-auto" />
          </div>
        )}
        {huntReady && (
          <HuntPickedBar
            locked={huntLocked}
            onFit={() => fitHunt(map.current, HUNT_ROOM)}
            className="absolute right-40 bottom-8 left-[calc(380px+2rem)] z-10 hidden lg:flex"
          />
        )}
        {/* Paste mode banner */}
        {(isPinCopied || isPinCut) && !drawing && !placing && (
          <div className="bg-primary font-hud text-primary-foreground absolute top-28 left-1/2 z-10 -translate-x-1/2 rounded-full px-4 py-1.5 text-xs font-semibold shadow-lg sm:top-20">
            Click the map to {isPinCut ? "move" : "paste"} the pin
          </div>
        )}

        {!drawing && !formCard && (
          <NearbyLocationsPanel
            className="absolute top-20 right-4 z-10"
            onSelectPlace={(c) => flyTo(c)}
            showLayer={showLayer}
          />
        )}

        <PinDetailAndActionsModal />
        <CopyCutPinModal />
        <HotspotDetailModal
          isOpen={Boolean(hotspotId)}
          setIsOpen={(o: boolean) => !o && setHotspotId(null)}
          hotspotId={hotspotId}
        />
        <AgentChat creatorId={brand?.id} brands={several} />
      </div>
    </HuntBrandContext.Provider>
  );
}

/**
 * The form card's content: the same pages as /pins/new, /pins/[id]/edit, /pins/hotspots/new and
 * /pins/hotspots/[id]/edit, in card mode (~/ui/form-card). Keyed per form, so each opens fresh.
 */
function MapFormCardHost({
  card,
  at,
  layerId,
  brand,
  brands,
}: {
  card: MapFormCard;
  at: { lat: number; lng: number } | null;
  layerId: string | null;
  brand?: ActingBrand;
  brands?: ActingBrand[];
}) {
  const close = useMapFormCard((s) => s.close);
  const open = useMapFormCard((s) => s.open);
  // A form reads its layer once, when it opens: switching layers later doesn't move it.
  const templateId = "template" in card ? card.template : undefined;
  const value = useMemo(
    () => ({ onClose: close, onDone: close, at, layerId, templateId, brand, brands }),
    [close, at, layerId, templateId, brand, brands],
  );
  const key = card.kind + ("id" in card ? card.id : "");
  if (card.kind === "hunts")
    return <HuntsCard onClose={close} onOpen={(id) => open({ kind: "hunt", id })} />;
  if (card.kind === "hunt")
    return (
      <HuntMaker
        key={card.id ?? "new"}
        id={card.id ?? undefined}
        onClose={close}
        // The list is one brand's; with several, back to the map with all their hunts.
        onList={() => (brands ? close() : open({ kind: "hunts" }))}
        onOpen={(id) => open({ kind: "hunt", id })}
      />
    );
  return (
    <FormCardProvider value={value}>
      {card.kind === "newPin" ? (
        <NewPinPage key={key} />
      ) : card.kind === "editPin" ? (
        <EditPinPage key={key} id={card.id} />
      ) : card.kind === "newHotspot" ? (
        <NewHotspotPage key={key} />
      ) : (
        <EditHotspotPage key={key} hotspotId={card.id} />
      )}
    </FormCardProvider>
  );
}
