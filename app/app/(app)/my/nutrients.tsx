import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { supabase } from '../../../src/lib/supabase';
import { useAuth } from '../../../src/lib/auth';
import { addDays, thDate, todayISO } from '../../../src/lib/gym';
import { fmt1 } from '../../../src/lib/me';
import { C, R } from '../../../src/lib/theme';
import { Card, Chips, Empty, Header, Screen, Txt } from '../../../src/ui';

type K = 'carb_g' | 'protein_g' | 'fat_g' | 'kcal';
const KINDS: { k: K; t: string; unit: string; color: () => string }[] = [
  { k: 'carb_g', t: 'คาร์บ', unit: 'g', color: () => C.carb },
  { k: 'protein_g', t: 'โปรตีน', unit: 'g', color: () => C.protein },
  { k: 'fat_g', t: 'ไขมัน', unit: 'g', color: () => C.fat },
  { k: 'kcal', t: 'แคลอรี', unit: 'kcal', color: () => C.accent },
];
type Row = { name: string; carb_g: number; protein_g: number; fat_g: number; kcal: number; times: number; grams: number };
const TOP = 12;

/**
 * Where the carbs / protein / fat / calories came from: every food eaten in the period with its grams of that
 * nutrient and its share of the total, biggest first. Same-named foods are added together.
 */
export default function Nutrients() {
  const { profile } = useAuth();
  const params = useLocalSearchParams<{ day?: string }>();
  const end = params.day || todayISO();
  const [span, setSpan] = useState<'1' | '7' | '30'>('1');
  const [kind, setKind] = useState<K>('kcal');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [days, setDays] = useState(0);
  const [all, setAll] = useState(false);
  const [view, setView] = useState<'all' | 'one'>('all');
  const from = addDays(end, 1 - Number(span));

  useEffect(() => {
    if (!profile) return;
    setRows(null); setAll(false);
    supabase.from('meals').select('eaten_on, items:meal_items(name,grams,kcal,protein_g,carb_g,fat_g)')
      .eq('user_id', profile.id).gte('eaten_on', from).lte('eaten_on', end).then(({ data }) => {
        const by: Record<string, Row> = {};
        const seen = new Set<string>();
        ((data as any[]) ?? []).forEach(m => (m.items ?? []).forEach((i: any) => {
          seen.add(m.eaten_on);
          const r = by[i.name] ??= { name: i.name, carb_g: 0, protein_g: 0, fat_g: 0, kcal: 0, times: 0, grams: 0 };
          r.carb_g += Number(i.carb_g); r.protein_g += Number(i.protein_g); r.fat_g += Number(i.fat_g); r.kcal += Number(i.kcal);
          r.grams += Number(i.grams || 0); r.times += 1;
        }));
        setRows(Object.values(by)); setDays(seen.size);
      });
  }, [profile, from, end]);

  const K0 = KINDS.find(x => x.k === kind)!;
  const total = (rows ?? []).reduce((s, r) => s + r[kind], 0);
  const list = (rows ?? []).filter(r => r[kind] > 0.05).sort((a, b) => b[kind] - a[kind]);
  const shown = all ? list : list.slice(0, TOP);
  const rest = list.slice(TOP);
  const restSum = rest.reduce((s, r) => s + r[kind], 0);
  const v = (n: number) => (kind === 'kcal' ? Math.round(n).toLocaleString('en-US') : fmt1(n));
  const range = span === '1' ? (end === todayISO() ? 'วันนี้' : thDate(end)) : `${thDate(from)} – ${thDate(end)}`;

  return (
    <Screen>
      <Header title="ได้สารอาหารจากอะไร" sub={range} back={() => router.back()} />
      <Chips options={[{ v: '1', t: end === todayISO() ? 'วันนี้' : 'วันนั้น' }, { v: '7', t: '7 วัน' }, { v: '30', t: '30 วัน' }]} value={span} onChange={v => setSpan(v as any)} />
      <Chips options={[{ v: 'all', t: 'ดูรวมหน้าเดียว' }, { v: 'one', t: 'แยกทีละอย่าง' }]} value={view} onChange={v => { setView(v as any); setAll(false); }} />
      {view === 'all' ? <AllAtOnce rows={rows} days={span === '1' ? 0 : days} sort={kind} setSort={setKind} /> : <>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {KINDS.map(x => {
          const on = x.k === kind;
          return (
            <Pressable key={x.k} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { setKind(x.k); setAll(false); }}
              style={{ flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: R.field, borderWidth: 1.5, borderColor: on ? x.color() : C.line, backgroundColor: on ? C.surface2 : 'transparent' }}>
              <Txt bold size={14} style={{ color: on ? x.color() : C.fg }}>{x.t}</Txt>
            </Pressable>
          );
        })}
      </View>

      {rows === null ? <Card><Txt muted>กำลังโหลด…</Txt></Card> : !list.length ? (
        <Card><Empty ic="utensils" title="ยังไม่มีข้อมูล" text={`ช่วงนี้ยังไม่ได้บันทึกอาหารที่มี${K0.t}`} /></Card>
      ) : (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <Txt bold style={{ flex: 1 }}>{`${K0.t}รวม`}</Txt>
            <Txt bold size={26} style={{ fontVariant: ['tabular-nums'], color: K0.color() }}>{v(total)}</Txt>
            <Txt muted>{K0.unit}</Txt>
          </View>
          {span !== '1' && days ? <Txt muted size={13}>{`เฉลี่ยวันละ ${v(total / days)} ${K0.unit} · จาก ${days} วันที่บันทึก`}</Txt> : null}
          {/* one stacked bar: who makes up the total */}
          <View style={{ flexDirection: 'row', height: 12, borderRadius: R.pill, overflow: 'hidden', backgroundColor: C.surface2 }}>
            {list.slice(0, 6).map((r, i) => (
              <View key={r.name} style={{ width: `${(r[kind] / total) * 100}%`, backgroundColor: K0.color(), opacity: 1 - i * 0.14, borderRightWidth: 1, borderRightColor: C.surface }} />
            ))}
          </View>
          <View style={{ gap: 0 }}>
            {shown.map(r => {
              const pct = (r[kind] / total) * 100;
              return (
                <View key={r.name} style={{ paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.line, gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Txt size={14.5} numberOfLines={1}>{r.name}</Txt>
                      {span !== '1' || r.times > 1 ? <Txt muted size={12}>{`${r.times} ครั้ง${r.grams ? ` · รวม ${Math.round(r.grams).toLocaleString('en-US')} g` : ''}`}</Txt> : null}
                    </View>
                    <Txt bold style={{ fontVariant: ['tabular-nums'] }}>{`${v(r[kind])} ${K0.unit}`}</Txt>
                    <Txt bold style={{ width: 52, textAlign: 'right', fontVariant: ['tabular-nums'], color: K0.color() }}>{`${pct < 1 ? pct.toFixed(1) : Math.round(pct)}%`}</Txt>
                  </View>
                  <View style={{ height: 6, borderRadius: R.pill, backgroundColor: C.surface2, overflow: 'hidden' }}>
                    <View style={{ width: `${pct}%`, height: 6, borderRadius: R.pill, backgroundColor: K0.color() }} />
                  </View>
                </View>
              );
            })}
            {rest.length && !all ? (
              <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={{ paddingVertical: 12, borderTopWidth: 1, borderTopColor: C.line, flexDirection: 'row', gap: 8 }}>
                <Txt bold style={{ flex: 1, color: C.accent }}>{`อื่น ๆ อีก ${rest.length} อย่าง · แตะเพื่อดู`}</Txt>
                <Txt bold style={{ fontVariant: ['tabular-nums'] }}>{`${v(restSum)} ${K0.unit}`}</Txt>
                <Txt bold style={{ width: 52, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{`${Math.round((restSum / total) * 100)}%`}</Txt>
              </Pressable>
            ) : null}
          </View>
        </Card>
      )}
      <Txt muted size={12.5}>อาหารชื่อเดียวกันรวมเป็นแถวเดียว · % คือสัดส่วนจาก{K0.t}ทั้งหมดในช่วงที่เลือก</Txt>
      </>}
    </Screen>
  );
}

/**
 * Everything on one page: the four totals on top, then each food with its kcal, carbs, protein and fat and the
 * share of each total, as one row. Tap a heading to sort by it.
 */
function AllAtOnce({ rows, days, sort, setSort }: { rows: Row[] | null; days: number; sort: K; setSort: (k: K) => void }) {
  const [more, setMore] = useState(false);
  if (rows === null) return <Card><Txt muted>กำลังโหลด…</Txt></Card>;
  if (!rows.length) return <Card><Empty ic="utensils" title="ยังไม่มีข้อมูล" text="ช่วงนี้ยังไม่ได้บันทึกอาหาร" /></Card>;
  const tot = Object.fromEntries(KINDS.map(x => [x.k, rows.reduce((s, r) => s + r[x.k], 0)])) as Record<K, number>;
  const list = [...rows].sort((a, b) => b[sort] - a[sort]);
  const shown = more ? list : list.slice(0, 15);
  const fmt = (k: K, n: number) => (k === 'kcal' ? Math.round(n).toLocaleString('en-US') : fmt1(n));
  const pct = (k: K, n: number) => { const p = tot[k] ? (n / tot[k]) * 100 : 0; return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`; };
  const ORDER: K[] = ['kcal', 'carb_g', 'protein_g', 'fat_g'];
  return <>
    <Card>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {ORDER.map(k => {
          const x = KINDS.find(y => y.k === k)!, on = sort === k;
          return (
            <Pressable key={k} accessibilityRole="button" accessibilityLabel={`เรียงตาม${x.t}`} accessibilityState={{ selected: on }} onPress={() => setSort(k)}
              style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 2, paddingVertical: 10, borderRadius: R.field, borderWidth: 1.5, borderColor: on ? x.color() : C.line }}>
              <Txt size={12.5} muted>{x.t}</Txt>
              <Txt bold size={17} style={{ color: x.color(), fontVariant: ['tabular-nums'] }}>{fmt(k, tot[k])}</Txt>
              <Txt size={11.5} muted>{days ? `เฉลี่ย ${fmt(k, tot[k] / days)}/วัน` : x.unit}</Txt>
            </Pressable>
          );
        })}
      </View>
      <Txt muted size={12.5}>{`เรียงตาม${KINDS.find(y => y.k === sort)!.t} · แตะหัวข้อด้านบนเพื่อเปลี่ยน`}</Txt>
    </Card>
    <Card style={{ gap: 0, paddingVertical: 6 }}>
      {shown.map(r => (
        <View key={r.name} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <Txt bold size={14.5} style={{ flex: 1 }} numberOfLines={1}>{r.name}</Txt>
            <Txt muted size={12}>{`${r.times > 1 ? `${r.times} ครั้ง` : ''}${r.grams ? `${r.times > 1 ? ' · ' : ''}${Math.round(r.grams).toLocaleString('en-US')} g` : ''}`}</Txt>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {ORDER.map(k => {
              const x = KINDS.find(y => y.k === k)!, has = r[k] > 0.05, w = tot[k] ? Math.min(100, (r[k] / tot[k]) * 100) : 0;
              return (
                <View key={k} style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <Txt size={13} style={{ fontVariant: ['tabular-nums'], color: has ? C.fg : C.muted }} numberOfLines={1}>
                    {has ? `${fmt(k, r[k])}${k === 'kcal' ? '' : 'g'}` : '–'}
                  </Txt>
                  <View style={{ height: 4, borderRadius: R.pill, backgroundColor: C.surface2, overflow: 'hidden' }}>
                    <View style={{ width: `${w}%`, height: 4, backgroundColor: x.color() }} />
                  </View>
                  <Txt bold size={12} style={{ color: has ? x.color() : C.muted, fontVariant: ['tabular-nums'] }}>{has ? pct(k, r[k]) : ''}</Txt>
                </View>
              );
            })}
          </View>
        </View>
      ))}
      {list.length > 15 ? (
        <Pressable accessibilityRole="button" onPress={() => setMore(!more)} style={{ paddingVertical: 12 }}>
          <Txt bold style={{ color: C.accent }}>{more ? 'ย่อ' : `ดูอีก ${list.length - 15} อย่าง`}</Txt>
        </Pressable>
      ) : null}
    </Card>
    <Txt muted size={12.5}>แต่ละช่อง: ปริมาณ และ % ของทั้งหมดในช่วงที่เลือก (kcal · คาร์บ · โปรตีน · ไขมัน) · อาหารชื่อเดียวกันรวมเป็นแถวเดียว</Txt>
  </>;
}
