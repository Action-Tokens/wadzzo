import { useState } from "react";
import { FlatList, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { HuntCard, HuntCardSkeleton } from "~/components/hunts/HuntCard";
import { ScreenHeader } from "~/components/shell/ScreenHeader";
import { ArButton } from "~/components/ui/ArButton";
import { SegmentedTabs } from "~/components/ui/SegmentedTabs";
import { Text } from "~/components/ui/Text";
import { useGeolocation } from "~/lib/ar/location";
import { useSession } from "~/lib/auth/session";
import { useAllHunts, useMyHunts } from "~/lib/hunts/api";
import type { FanHunt } from "~/lib/hunts/types";

type Tab = "near" | "mine";

/**
 * ── /hunts ─────────────────────────────────────────────────────────────────
 *
 * Port of wadzzoAR's /hunts. Brands' treasure hunts (docs/hunts): a paper map to follow, with a
 * piece of a puzzle at every spot. Near you first; "Mine" is the ones you started, ended ones too.
 */
export default function HuntsScreen() {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>("near");
  const requireAuth = useSession((s) => s.requireAuth);
  const { fix } = useGeolocation();
  const near = useAllHunts(fix, tab === "near");
  const mine = useMyHunts(tab === "mine");
  const active = tab === "near" ? near : mine;
  const items = active.data ?? [];

  return (
    <View className="flex-1 bg-ar-bg">
      <ScreenHeader back eyebrow="From brands" title="Hunts" />
      <FlatList<FanHunt>
        data={active.isLoading ? [] : items}
        keyExtractor={(h) => h.id}
        ListHeaderComponent={
          <SegmentedTabs
            className="mx-5 mb-3.5"
            value={tab}
            onChange={(t) => {
              if (t === "mine" && !requireAuth("hunt", () => setTab("mine"))) return;
              setTab(t);
            }}
            tabs={[
              { id: "near", label: "Near you" },
              { id: "mine", label: "Mine" },
            ]}
          />
        }
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        renderItem={({ item }) => (
          <View className="px-5">
            <HuntCard hunt={item} fix={fix} />
          </View>
        )}
        onRefresh={() => void active.refetch()}
        refreshing={active.isRefetching}
        ListEmptyComponent={
          active.isLoading ? (
            <View className="gap-3 px-5">
              {Array.from({ length: 3 }, (_, i) => (
                <HuntCardSkeleton key={i} />
              ))}
            </View>
          ) : active.isError ? (
            <View className="mx-5 flex-row items-center justify-between gap-3 rounded-ar border border-ar-danger/40 bg-ar-danger/10 px-3.5 py-2.5">
              <Text className="text-[12px] text-ar-danger">Couldn&rsquo;t load hunts.</Text>
              <ArButton size="sm" variant="outline" onPress={() => void active.refetch()}>
                Retry
              </ArButton>
            </View>
          ) : (
            <View className="items-center py-14">
              <Text className="font-hud text-[13px] font-bold uppercase tracking-[1.8px] text-ar-dim">No hunts yet</Text>
              <Text className="mt-1.5 max-w-[17rem] text-center text-[12.5px] leading-5 text-ar-faint">
                {tab === "near" ? "When brands publish a hunt, it shows up here, nearest first." : "Start a hunt and it stays here until you finish."}
              </Text>
            </View>
          )
        }
      />
    </View>
  );
}
