import { Ionicons } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { overviewA11y, overviewLine, type ParticipationSplit } from '@/lib/reports';

type IconName = keyof typeof Ionicons.glyphMap;

const ITEMS: { title: string; desc: string; icon: IconName; href: string }[] = [
  { title: 'Participation today', desc: 'Who has revised, who is pending', icon: 'people-outline', href: '/(teacher)/participation' },
  { title: 'Students', desc: 'Manage accounts and classes', icon: 'school-outline', href: '/(teacher)/students' },
  { title: 'Performance', desc: 'Accuracy by topic and student', icon: 'bar-chart-outline', href: '/(teacher)/reports' },
];

/**
 * Class overview: today's split as a 3-part bar (done / started / not yet, each also a counted
 * word in the legend, so colour is never the only signal), then the links. `split` is null
 * until participation loads or when it cannot (the links still show).
 */
export function ClassOverview({ split }: { split?: ParticipationSplit | null }) {
  const theme = useTheme();
  const router = useRouter();
  const parts = split
    ? [
        { key: 'done', n: split.done, label: 'done', color: theme.ok },
        { key: 'started', n: split.started, label: 'started', color: theme.pending },
        { key: 'notYet', n: split.notYet, label: 'not yet', color: theme.track },
      ]
    : [];
  return (
    <View style={styles.wrap}>
      <Text style={[styles.heading, { color: theme.text }]} accessibilityRole="header">
        Class overview
      </Text>
      {split ? (
        <View
          style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.hairline }]}
          accessible
          accessibilityLabel={overviewA11y(split)}
        >
          <Text style={[styles.big, { color: theme.text }]}>{overviewLine(split)}</Text>
          {split.total > 0 ? (
            <View style={[styles.seg, { backgroundColor: theme.track }]}>
              {parts.map((p) => (p.n > 0 ? <View key={p.key} style={{ flex: p.n, backgroundColor: p.color }} /> : null))}
            </View>
          ) : null}
          <View style={styles.stats}>
            {parts.map((p) => (
              <View key={p.key} style={styles.stat}>
                <View style={[styles.swatch, { backgroundColor: p.color, borderColor: theme.border }]} />
                <Text style={[styles.statN, { color: theme.text }]}>{p.n}</Text>
                <Text style={[styles.statLabel, { color: theme.textSecondary }]}>{p.label}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}
      {ITEMS.map((it) => (
        <Pressable
          key={it.title}
          onPress={() => router.push(it.href as Href)}
          accessibilityRole="link"
          accessibilityLabel={`${it.title}. ${it.desc}`}
          style={({ pressed }) => [styles.row, { backgroundColor: theme.backgroundElement }, pressed && { opacity: 0.8 }]}
        >
          <View style={[styles.iconWrap, { backgroundColor: theme.primarySoft }]}>
            <Ionicons name={it.icon} size={20} color={theme.primaryText} />
          </View>
          <View style={styles.text}>
            <Text style={[styles.title, { color: theme.text }]}>{it.title}</Text>
            <Text style={[styles.desc, { color: theme.textSecondary }]}>{it.desc}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8, marginTop: 8 },
  heading: { ...Type.heading, fontSize: 17 },
  card: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 10 },
  big: { ...Type.heading, fontSize: 18, lineHeight: 24 },
  seg: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', gap: 2 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, rowGap: 4 },
  stat: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  swatch: { width: 10, height: 10, borderRadius: 3, borderWidth: StyleSheet.hairlineWidth },
  statN: { ...Type.bodyBold, fontSize: 13 },
  statLabel: { ...Type.body, fontSize: 13 },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 14 },
  iconWrap: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 1 },
  title: { ...Type.bodySemi, fontSize: 15 },
  desc: { ...Type.body, fontSize: 12 },
});
