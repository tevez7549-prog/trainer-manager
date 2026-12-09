import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Image, Platform, Pressable, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { supabase, thError } from '../../../src/lib/supabase';
import { useAuth } from '../../../src/lib/auth';
import { addDays, thDate, todayISO } from '../../../src/lib/gym';
import { useMemberTabs } from '../../../src/lib/nav';
import {
  ACTIVITY, addItem, calcTarget, fmt1, latestTarget, loadDay, MEAL_NAMES, totals,
  type Food, type Meal, type MealItem, type Target,
} from '../../../src/lib/me';
import { Btn, Card, Chips, ConfirmBtn, Field, H, Header, Label, Notice, Row, Screen, Select, Toggle, Txt } from '../../../src/ui';
import { DayTotals } from '../../../src/ui/Macro';
import { FoodHistory } from '../../../src/ui/FoodHistory';
import { Icon } from '../../../src/ui/Icon';
import { TabBar } from '../../../src/ui/TabBar';
import { gramsOf, MacroSplit, STYLES, type Split } from '../../../src/ui/MacroSplit';
import { ScrollBox } from '../../../src/ui/ScrollBox';
import { Quota } from '../../../src/ui/Quota';
import { C, R } from '../../../src/lib/theme';
import { getLang } from '../../../src/lib/i18n';

type Comment = { id: string; meal_id: string; body: string; created_at: string; author: { display_name: string } | null };
type Mode = 'photo' | 'ai' | 'search' | 'fav' | 'recent' | 'custom';
type NewItem = Omit<MealItem, 'id' | 'meal_id'>;
const SHORT: Record<string, string> = { 'มื้อเช้า': 'เช้า', 'มื้อกลางวัน': 'เที่ยง', 'มื้อเย็น': 'เย็น', 'ของว่าง': 'ว่าง' };
// English words don't fit the small badge, so English shows an icon instead
const MEAL_IC: Record<string, any> = { 'มื้อเช้า': 'sun', 'มื้อกลางวัน': 'utensils', 'มื้อเย็น': 'moon', 'ของว่าง': 'star' };
const mealNow = () => { const h = new Date().getHours(); return h < 10 ? 'มื้อเช้า' : h < 15 ? 'มื้อกลางวัน' : h < 21 ? 'มื้อเย็น' : 'ของว่าง'; };
const scaled = (f: Food, x: number, ai = false): NewItem => ({
  name: f.name_th, grams: f.serving_g > 0 ? Math.round(f.serving_g * x) : null, kcal: Math.round(f.kcal * x), protein_g: +(f.protein_g * x).toFixed(1),
  carb_g: +(f.carb_g * x).toFixed(1), fat_g: +(f.fat_g * x).toFixed(1), from_ai: ai, food_id: f.id,
});
const macroLine = (i: { kcal: number; protein_g: number; carb_g: number; fat_g: number }) =>
  `${Math.round(i.kcal)} kcal · P ${Math.round(i.protein_g)} C ${Math.round(i.carb_g)} F ${Math.round(i.fat_g)}`;

export default function FoodPage() {
  const memberTabs = useMemberTabs();
  const { profile } = useAuth();
  const { add } = useLocalSearchParams<{ add?: string }>();
  const [day, setDay] = useState(todayISO());
  const [meals, setMeals] = useState<Meal[]>([]);
  const [target, setTarget] = useState<Target | null | undefined>(undefined);
  const [comments, setComments] = useState<Comment[]>([]);
  const [sheet, setSheet] = useState<{ mode: Mode; meal: string; at: 'top' | 'slot' } | null>(add ? { mode: 'search', meal: mealNow(), at: 'top' } : null);
  const mode = sheet?.at === 'top' ? sheet.mode : null;
  const setMode = (m: Mode | null) => setSheet(m ? { mode: m, meal: mealNow(), at: 'top' } : null);
  const [setting, setSetting] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null);
  const [extra, setExtra] = useState<string[]>([]);       // meals added on screen, saved when the first food goes in
  const [naming, setNaming] = useState(false);

  const load = useCallback(async () => {
    if (!profile) return;
    const [m, t] = await Promise.all([loadDay(profile.id, day), latestTarget(profile.id)]);
    setMeals(m); setTarget(t);
    if (m.length) {
      const { data } = await supabase.from('meal_comments').select('id,meal_id,body,created_at,author:profiles!meal_comments_author_id_fkey(display_name)')
        .in('meal_id', m.map(x => x.id)).order('created_at');
      setComments(((data as any) ?? []) as Comment[]);
    } else setComments([]);
  }, [profile, day]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const done = (t: string, ok = true) => { setMsg({ t, ok }); load(); };
  useEffect(() => { setExtra([]); setNaming(false); }, [day]);
  // the four usual meals, then any extra ones saved that day, then ones just added on screen
  const slots = [...MEAL_NAMES, ...meals.filter(m => !MEAL_NAMES.includes(m.name)).map(m => m.name),
    ...extra.filter(n => !MEAL_NAMES.includes(n) && !meals.some(m => m.name === n))];
  function addSlot(n: string) {
    const name = n.trim();
    if (!name) return;
    if (!slots.includes(name)) setExtra(x => [...x, name]);
    setNaming(false); setSheet({ mode: 'search', meal: name, at: 'slot' });
  }
  async function dropSlot(name: string) {
    const m = meals.find(x => x.name === name);
    setExtra(x => x.filter(n => n !== name));
    if (sheet?.meal === name) setSheet(null);
    if (!m) return;
    const { error } = await supabase.from('meals').delete().eq('id', m.id);
    if (error) done(thError(error), false); else done(`ลบ${name}แล้ว`);
  }
  async function del(i: MealItem) {
    const { error } = await supabase.from('meal_items').delete().eq('id', i.id);
    if (error) done(thError(error), false); else done(`ลบ ${i.name} แล้ว`);
  }
  async function edit(i: MealItem, e: AiItem) {
    const patch = { name: e.name, grams: e.grams, kcal: Math.round(e.kcal), protein_g: e.protein_g, carb_g: e.carb_g, fat_g: e.fat_g, from_ai: false };
    const { error } = await supabase.from('meal_items').update(patch).eq('id', i.id);
    if (error) done(thError(error), false); else done(`แก้ ${e.name} แล้ว`);
  }
  const today = day === todayISO();


  return (
    <Screen footer={<TabBar tabs={memberTabs} active="food" />}>
      <Header title="อาหาร" right={
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Pressable accessibilityRole="button" accessibilityLabel="วันก่อน" onPress={() => setDay(addDays(day, -1))} style={{ padding: 10 }}><Icon name="chevron-left" size={20} /></Pressable>
          <Txt bold size={14}>{today ? 'วันนี้' : thDate(day)}</Txt>
          <Pressable accessibilityRole="button" accessibilityLabel="วันถัดไป" disabled={today} onPress={() => setDay(addDays(day, 1))} style={{ padding: 10, opacity: today ? 0.3 : 1 }}><Icon name="chevron-right" size={20} /></Pressable>
        </View>} />
      {msg ? <Notice text={msg.t} kind={msg.ok ? 'ok' : 'bad'} /> : null}

      <Pressable accessibilityRole="button" accessibilityLabel="ดูหรือเปลี่ยนเป้า" onPress={() => setSetting(!setting)}>
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <H size={17} style={{ flex: 1 }}>{today ? 'วันนี้กินไปแล้ว' : `กินไปแล้ว ${thDate(day)}`}</H>
            <Txt muted size={13}>{target ? 'แตะเพื่อดูเป้า' : 'แตะเพื่อตั้งเป้า'}</Txt>
          </View>
          <DayTotals t={totals(meals.flatMap(m => m.items))} target={target ?? null} />
          {target && target.set_by && target.set_by !== profile?.id ? <Txt muted size={13}>เป้านี้ตั้งโดยเทรนเนอร์</Txt> : null}
        </Card>
      </Pressable>
      {meals.some(m => m.items.length) ? (
        <Pressable accessibilityRole="button" onPress={() => router.push(`/my/nutrients?day=${day}` as any)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12, paddingHorizontal: 16, borderRadius: R.card, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line }}>
          <Icon name="list" size={18} color={C.accent} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt bold>ได้สารอาหารจากอะไร</Txt>
            <Txt muted size={13}>คาร์บ โปรตีน ไขมัน แยกตามอาหาร</Txt>
          </View>
          <Icon name="chevron-right" size={18} color={C.muted} />
        </Pressable>
      ) : null}
      {setting ? <TargetForm current={target ?? null} onDone={(t) => { setSetting(false); if (t) done(t); }} /> : null}
      {today && profile && target !== undefined ? <Quota userId={profile.id} eaten={totals(meals.flatMap(m => m.items))} target={target} /> : null}

      <Label>{today ? 'มื้อวันนี้' : `มื้อวันที่ ${thDate(day)}`}</Label>
      <Card style={{ gap: 0, paddingVertical: 4 }}>
        {slots.map(name => {
          const m = meals.find(x => x.name === name);
          const custom = !MEAL_NAMES.includes(name);
          const items = m?.items ?? [];
          const t = totals(items), cs = comments.filter(c => c.meal_id === m?.id), on = !!m && open === m.id;
          const adding = sheet?.at === 'slot' && sheet.meal === name;
          return (
            <View key={name} style={{ borderBottomWidth: 1, borderBottomColor: C.line }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingVertical: 8 }}>
                <Pressable accessibilityRole="button" disabled={!items.length} onPress={() => setOpen(on ? null : m!.id)} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 0 }}>
                  <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: items.length ? C.accentSoft : C.surface2, alignItems: 'center', justifyContent: 'center' }}>
                    {getLang() === 'en' || custom ? <Icon name={MEAL_IC[name] ?? 'utensils'} size={20} color={items.length ? C.accent : C.muted} />
                      : <Txt bold size={13} style={{ color: items.length ? C.accent : C.muted }}>{SHORT[name] ?? name}</Txt>}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    {items.length ? <>
                      <Txt bold numberOfLines={1}>{items.map(i => i.name).join(', ')}</Txt>
                      <Txt muted size={13}>{macroLine({ kcal: t.kcal, protein_g: t.p, carb_g: t.c, fat_g: t.f })}{cs.length ? ` · ${cs.length} ข้อความ` : ''}</Txt>
                    </> : <Txt muted>{name}</Txt>}
                  </View>
                </Pressable>
                {custom && !items.length ? <ConfirmBtn label="ลบ" confirmLabel="ลบมื้อ" onConfirm={() => dropSlot(name)} /> : null}
                <Pressable accessibilityRole="button" accessibilityLabel={`เพิ่มอาหาร${name}`} onPress={() => setSheet(adding ? null : { mode: 'search', meal: name, at: 'slot' })}
                  style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: adding ? C.accentSoft : C.surface2, opacity: pressed ? 0.7 : 1 })}>
                  <Icon name={adding ? 'x' : 'plus'} size={20} color={C.accent} />
                </Pressable>
              </View>
              {adding ? <View style={{ paddingBottom: 12 }}><AddSheet bare mode={sheet!.mode} meal={name} day={day} onDone={(tt) => { setSheet(null); if (tt) done(tt); }} /></View> : null}
              {on ? <View style={{ paddingBottom: 10, gap: 6 }}>
                {items.map(i => <ItemRow key={i.id} i={i} onDelete={() => del(i)} onEdit={e => edit(i, e)} />)}
                {custom ? <ConfirmBtn label={`ลบ${name}ทั้งมื้อ`} confirmLabel={`ยืนยันลบ ${items.length} รายการ`} onConfirm={() => dropSlot(name)} /> : null}
                {cs.map(c => (
                  <View key={c.id} style={{ flexDirection: 'row', gap: 8, padding: 10, borderRadius: R.field, backgroundColor: C.infoBg }}>
                    <Icon name="message" size={18} color={C.infoFg} />
                    <Txt size={14} style={{ color: C.infoFg, flex: 1 }}><Txt bold size={14} style={{ color: C.infoFg }}>{c.author?.display_name ?? 'เทรนเนอร์'}: </Txt>{c.body}</Txt>
                  </View>
                ))}
              </View> : null}
            </View>
          );
        })}
        {naming ? <AddMealName taken={slots} onAdd={addSlot} onCancel={() => setNaming(false)} />
          : <Pressable accessibilityRole="button" onPress={() => setNaming(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}>
            <View style={{ width: 44, height: 44, borderRadius: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="plus" size={20} color={C.accent} />
            </View>
            <Txt bold style={{ color: C.accent }}>เพิ่มมื้อ</Txt>
            <Txt muted size={13} style={{ flex: 1 }} numberOfLines={1}>เช่น ของว่างบ่าย, หลังเทรน</Txt>
          </Pressable>}
      </Card>
      <Label>เพิ่มเร็ว</Label>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Tile icon="camera" label="ถ่ายรูป" sub="AI คำนวณให้" ai primary on={mode === 'photo'} onPress={() => setMode(mode === 'photo' ? null : 'photo')} />
        <Tile icon="message" label="พิมพ์บอก AI" sub="เช่น กะเพราหมู 1 จาน" ai on={mode === 'ai'} onPress={() => setMode(mode === 'ai' ? null : 'ai')} />
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Tile icon="search" label="ค้นหา" sub="คลังอาหาร + ของฉัน" on={mode === 'search'} onPress={() => setMode(mode === 'search' ? null : 'search')} />
        <Tile icon="star" label="เมนูโปรด" on={mode === 'fav'} onPress={() => setMode(mode === 'fav' ? null : 'fav')} />
      </View>
      <Card style={{ gap: 0, paddingVertical: 4 }}>
        <Row ic="repeat" title="กินล่าสุด" sub="กดซ้ำได้ ไม่ต้องค้นใหม่" onPress={() => setMode(mode === 'recent' ? null : 'recent')} />
        <Row ic="pencil" title="สร้างเมนูเอง" sub="กรอกโปรตีน คาร์บ ไขมัน แล้วคำนวณแคลให้" onPress={() => setMode(mode === 'custom' ? null : 'custom')} />
      </Card>
      {sheet?.at === 'top' ? <AddSheet key={sheet.mode} mode={sheet.mode} meal={sheet.meal} day={day} slots={slots} onDone={(t) => { setSheet(null); if (t) done(t); }} /> : null}

      {/* history sits at the bottom, closed until tapped */}
      {profile ? <FoodHistory userId={profile.id} target={target ?? null} day={day} onPickDay={setDay} refresh={meals} /> : null}

    </Screen>
  );
}

/** Quick-add tile. AI tiles carry a sparkle badge so people learn "this one asks the AI". */
function Tile({ icon, label, sub, onPress, primary, on, ai }: { icon: string; label: string; sub?: string; onPress: () => void; primary?: boolean; on?: boolean; ai?: boolean }) {
  const bg = primary ? C.brand : on ? C.accentSoft : C.surface, fg = primary ? C.brandInk : on ? C.accent : C.fg;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: !!on }} accessibilityLabel={`${label}${ai ? ' ใช้ AI' : ''}`} onPress={onPress}
      style={({ pressed }) => ({ flex: 1, minHeight: 100, borderRadius: R.card, backgroundColor: bg, padding: 14, justifyContent: 'space-between', gap: 8,
        borderWidth: on && !primary ? 1.5 : 0, borderColor: C.accent, opacity: pressed ? 0.85 : 1 })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Icon name={icon} size={24} color={fg} />
        {ai ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 3, borderRadius: R.pill, backgroundColor: primary ? C.brandInk : C.accentSoft }}>
            <Icon name="sparkles" size={14} color={primary ? C.brand : C.accent} />
            <Txt bold size={12} style={{ color: primary ? C.brand : C.accent }}>AI</Txt>
          </View>
        ) : null}
      </View>
      <View>
        <Txt bold size={15} style={{ color: fg }}>{label}</Txt>
        {sub ? <Txt size={12.5} style={{ color: fg, opacity: 0.75 }}>{sub}</Txt> : null}
      </View>
    </Pressable>
  );
}

function ItemRow({ i, onDelete, onEdit }: { i: MealItem; onDelete: () => void; onEdit: (e: AiItem) => void }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  if (editing) {
    // the amount is the grams when known (changing it scales everything), otherwise 1 portion
    const asAi: AiItem = { name: i.name, amount: i.grams ? Number(i.grams) : 1, unit: i.grams ? 'กรัม' : 'ที่', grams: i.grams,
      kcal: i.kcal, protein_g: i.protein_g, carb_g: i.carb_g, fat_g: i.fat_g };
    return (
      <View style={{ paddingLeft: 56 }}>
        <AiEdit item={asAi} onCancel={() => setEditing(false)} onDone={e => { setEditing(false); setOpen(false); onEdit(e); }} />
      </View>
    );
  }
  return (
    <View style={{ gap: 6, paddingLeft: 56 }}>
      <Pressable accessibilityRole="button" onPress={() => setOpen(!open)} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Txt size={15}>{i.name}{i.grams ? ` · ${fmt1(i.grams)} g` : ''}{i.from_ai ? ' · ผลจำลอง' : ''}</Txt>
          <Txt muted size={12.5}>{macroLine(i)}</Txt>
        </View>
      </Pressable>
      {open ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn kind="ghost" icon="pencil" label="แก้ไข" onPress={() => setEditing(true)} style={{ flex: 1 }} />
          <View style={{ flex: 1 }}><ConfirmBtn label="ลบ" confirmLabel="ยืนยันลบ" onConfirm={onDelete} /></View>
        </View>
      ) : null}
    </View>
  );
}

/** One sheet for every way of adding: pick the meal, then the food */
function AddSheet({ mode: mode0, meal: meal0, day, bare, slots, onDone }: { mode: Mode; meal: string; day: string; bare?: boolean; slots?: string[]; onDone: (msg?: string) => void }) {
  const { profile } = useAuth();
  const [meal, setMeal] = useState(meal0);
  const [mode, setMode] = useState<Mode>(mode0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [making, setMaking] = useState(false);   // creating a favourite: no meal to pick

  async function save(item: NewItem) {
    setBusy(true); setErr('');
    const { error } = await addItem(profile!.id, day, meal, item);
    setBusy(false);
    if (error) { setErr(thError(error)); return; }
    onDone(`เพิ่ม ${item.name} ใน${meal}แล้ว`);
  }
  const title = { photo: 'ถ่ายรูปอาหาร · AI', ai: 'พิมพ์บอก AI', search: 'ค้นหาอาหาร', fav: 'เมนูโปรด', recent: 'กินล่าสุด', custom: 'สร้างเมนูเอง' }[mode];

  const body = <>
      {!bare ? <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <H size={17} style={{ flex: 1 }}>{title}</H>
        <Pressable accessibilityRole="button" accessibilityLabel="ปิด" onPress={() => onDone()} hitSlop={8}><Icon name="x" size={20} color={C.muted} /></Pressable>
      </View> : null}
      {bare ? <Chips options={[{ v: 'ai', t: '✦ AI' }, { v: 'search', t: 'ค้นหา' }, { v: 'fav', t: 'โปรด' }, { v: 'recent', t: 'ล่าสุด' }, { v: 'custom', t: 'สร้างเอง' }, { v: 'photo', t: '✦ ถ่ายรูป' }] as { v: Mode; t: string }[]} value={mode} onChange={setMode} />
        : making || (mode === 'photo' && slots?.length) ? null
          : <Txt muted size={13}>{`เพิ่มลง${meal} · มื้ออื่นกด + ที่มื้อนั้นด้านบน`}</Txt>}
      {err ? <Notice text={err} /> : null}
      {mode === 'search' ? <SearchFoods onPick={save} busy={busy} /> : null}
      {mode === 'fav' ? <Favorites onPick={save} busy={busy} onMaking={setMaking} /> : null}
      {mode === 'recent' ? <Recent onPick={save} /> : null}
      {mode === 'custom' ? <Custom onSave={save} busy={busy} /> : null}
      {mode === 'photo' ? <AiText photo onSave={save} busy={busy}
        picker={!bare && slots?.length ? <Chips label="เพิ่มลงมื้อ" options={slots.map(n => ({ v: n, t: n }))} value={meal} onChange={setMeal} /> : undefined} /> : null}
      {mode === 'ai' ? <AiText onSave={save} busy={busy} /> : null}
  </>;
  return bare ? <View style={{ gap: 12 }}>{body}</View> : <Card>{body}</Card>;
}

/** Search the food library on the server (≈13k items): every word must match; waits for the user to stop typing */
function useFoodSearch(term: string) {
  const [res, setRes] = useState<{ q: string; list: Food[] } | null>(null);
  useEffect(() => {
    if (!term) { setRes(null); return; }
    let live = true;
    const t = setTimeout(() => {
      supabase.rpc('search_foods', { q: term, lim: 20 }).then(({ data }) => { if (live) setRes({ q: term, list: (data as Food[]) ?? [] }); });
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [term]);
  return { list: res?.list ?? [], loading: !!term && res?.q !== term };
}
/** My favourite foods (own menus included when starred) */
function useFavFoods(ids: Set<string>) {
  const [foods, setFoods] = useState<Food[] | null>(null);
  const key = [...ids].sort().join(',');
  useEffect(() => {
    if (!key) { setFoods([]); return; }
    supabase.from('foods').select('*').in('id', key.split(',')).order('name_th').then(({ data }) => setFoods((data as Food[]) ?? []));
  }, [key]);
  return foods;
}
function useFavIds() {
  const { profile } = useAuth();
  const [ids, setIds] = useState<Set<string>>(new Set());
  const load = useCallback(() => {
    if (profile) supabase.from('food_favorites').select('food_id').eq('user_id', profile.id).then(({ data }) => setIds(new Set(((data as any[]) ?? []).map(x => x.food_id))));
  }, [profile]);
  useEffect(() => { load(); }, [load]);
  async function toggle(id: string) {
    if (ids.has(id)) await supabase.from('food_favorites').delete().eq('user_id', profile!.id).eq('food_id', id);
    else await supabase.from('food_favorites').insert({ user_id: profile!.id, food_id: id });
    load();
  }
  return { ids, toggle, reload: load };
}

const SERVING_TH: [RegExp, string][] = [[/\btbsp\b/i, 'ช้อนโต๊ะ'], [/\btsp\b/i, 'ช้อนชา'], [/\bcups?\b/i, 'ถ้วย'], [/\bslices?\b/i, 'แผ่น'], [/\bpieces?\b/i, 'ชิ้น'],
  [/\bservings?\b/i, 'ที่'], [/\boz\b/i, 'ออนซ์'], [/\blb\b/i, 'ปอนด์'], [/\bfl oz\b/i, 'fl oz']];
const servingLabel = (s: string) => SERVING_TH.reduce((t, [re, th]) => t.replace(re, th), s);

/** Pick a food, then how much: quick portion sizes from the library, ×½ ×1 ×2, or the real grams eaten — or edit the values by hand */
function Portion({ f, onAdd, onBack, busy }: { f: Food; onAdd: (i: NewItem) => void; onBack: () => void; busy: boolean }) {
  const byWeight = f.serving_g > 0;
  const base = byWeight ? `${fmt1(f.serving_g)} กรัม` : `1 ${f.unit || 'ที่'}`;
  // weight foods: portions are grams (x = grams / serving_g); per-item foods: portions are multipliers
  const opts: { v: number; t: string }[] = [{ v: 1, t: base }];
  (f.servings ?? []).forEach(([label, n]) => {
    const v = byWeight ? n / f.serving_g : n;
    if (v > 0 && !opts.some(o => Math.abs(o.v - v) < 0.001)) opts.push({ v, t: byWeight ? `${servingLabel(label)} (${fmt1(n)} ก.)` : servingLabel(label) });
  });
  [0.5, 2].forEach(v => { if (!opts.some(o => Math.abs(o.v - v) < 0.001)) opts.push({ v, t: `×${v}` }); });
  const [x, setX] = useState(1);
  const [g, setG] = useState('');
  // a typed amount (what you really ate) wins over the buttons
  const mult = byWeight && Number(g) > 0 ? Number(g) / f.serving_g : x;
  const [editing, setEditing] = useState(false);
  const [own, setOwn] = useState<NewItem | null>(null);   // values typed over by hand
  const item = own ?? scaled(f, mult);
  if (editing) {
    const asAi: AiItem = { name: item.name, amount: byWeight ? (item.grams ?? 0) : +mult.toFixed(2), unit: byWeight ? 'กรัม' : (f.unit || 'ที่'),
      grams: item.grams, kcal: item.kcal, protein_g: item.protein_g, carb_g: item.carb_g, fat_g: item.fat_g };
    return <AiEdit item={asAi} onCancel={() => setEditing(false)} onDone={e => {
      setOwn({ name: e.name, grams: e.grams, kcal: Math.round(e.kcal), protein_g: e.protein_g, carb_g: e.carb_g, fat_g: e.fat_g, from_ai: false, food_id: null });
      setEditing(false);
    }} />;
  }
  return <>
    <Txt bold>{own ? own.name : f.name_th}</Txt>
    {own ? <>
      <Txt muted size={13}>แก้ค่าเองแล้ว · ค่าในระบบต่อ {base} = {Math.round(f.kcal)} kcal</Txt>
      <Txt muted size={14}>{macroLine(own)}{own.grams ? ` · ${Math.round(own.grams)} ก.` : ''}</Txt>
      <Btn kind="ghost" label="กลับไปใช้ค่าในระบบ" onPress={() => setOwn(null)} />
    </> : <>
      <Txt muted size={13}>ค่าในระบบต่อ {base} = {Math.round(f.kcal)} kcal</Txt>
      <Chips label="ปริมาณ" options={opts.slice(0, 7)} value={g ? null : x} onChange={v => { setX(v); setG(''); }} />
      {byWeight ? <Field label="หรือกรอกที่กินจริง (กรัม)" value={g} onChangeText={v => setG(v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" placeholder={`เช่น ${Math.round(f.serving_g * 1.5)}`} /> : null}
      <Txt muted size={14}>{macroLine(item)}{byWeight ? ` · ${Math.round(f.serving_g * mult)} ก.` : ''}</Txt>
    </>}
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <Btn kind="ghost" icon="pencil" label="แก้ไข" onPress={() => setEditing(true)} style={{ flex: 1 }} />
      <Btn label="เพิ่ม" onPress={() => onAdd(item)} loading={busy} style={{ flex: 2 }} />
    </View>
    <Btn kind="ghost" label="เลือกอย่างอื่น" onPress={onBack} />
  </>;
}

const ROW_H = 64;   // one result row; the list box shows 5, the rest scroll inside it
function FoodList({ foods, onPick, fav, onEdit }: { foods: Food[]; onPick: (f: Food) => void; fav: ReturnType<typeof useFavIds>; onEdit?: (f: Food) => void }) {
  return (
    <ScrollBox maxHeight={ROW_H * 5}>
      {foods.map(f => (
        <View key={f.id} style={{ flexDirection: 'row', alignItems: 'center', height: ROW_H, borderBottomWidth: 1, borderBottomColor: C.line }}>
          <Pressable accessibilityRole="button" onPress={() => onPick(f)} style={({ pressed }) => ({ flex: 1, flexDirection: 'row', paddingVertical: 12, opacity: pressed ? 0.6 : 1 })}>
            <View style={{ flex: 1, minWidth: 0, paddingRight: 8 }}>
              <Txt numberOfLines={1}>{f.name_th}</Txt>
              <Txt muted size={12.5} numberOfLines={1}>{Math.round(f.kcal)} kcal / {f.serving_g > 0 ? `${fmt1(f.serving_g)} ก.` : `1 ${f.unit || 'ที่'}`}{f.category ? ` · ${f.category}` : ''}</Txt>
            </View>
          </Pressable>
          {onEdit ? <Pressable accessibilityRole="button" accessibilityLabel={`แก้ ${f.name_th}`} onPress={() => onEdit(f)}
            style={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="pencil" size={18} color={C.muted} />
          </Pressable> : null}
          <Pressable accessibilityRole="button" accessibilityLabel={fav.ids.has(f.id) ? `เอา ${f.name_th} ออกจากเมนูโปรด` : `เพิ่ม ${f.name_th} เป็นเมนูโปรด`}
            onPress={() => fav.toggle(f.id)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="star" size={20} color={fav.ids.has(f.id) ? C.cautionFg : C.muted} />
          </Pressable>
        </View>
      ))}
    </ScrollBox>
  );
}

function SearchFoods({ onPick, busy }: { onPick: (i: NewItem) => void; busy: boolean }) {
  const fav = useFavIds();
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<Food | null>(null);
  const term = q.trim();
  // nothing listed until the user types; the server sends the closest matches, my favourites go first
  const { list, loading } = useFoodSearch(term);
  const found = useMemo(() => [...list].sort((a, b) => Number(!fav.ids.has(a.id)) - Number(!fav.ids.has(b.id))), [list, fav.ids]);
  if (pick) return <Portion f={pick} onAdd={onPick} onBack={() => setPick(null)} busy={busy} />;
  return <>
    <Field label="ค้นหา" value={q} onChangeText={setQ} placeholder="พิมพ์ชื่ออาหาร เช่น กะเพรา อกไก่" icon="search" autoFocus />
    {term && found.length ? <Txt muted size={12.5}>พบ {found.length}{found.length >= 20 ? '+' : ''} รายการ{found.length > 5 ? ' · เลื่อนในกรอบเพื่อดูเพิ่ม' : ''}</Txt> : null}
    {term ? <FoodList foods={found} onPick={setPick} fav={fav} /> : null}
    {term && loading && !found.length ? <Txt muted>กำลังค้นหา…</Txt> : null}
    {term && !loading && !found.length ? <Txt muted>ไม่เจอ "{term}" · ลองคำสั้นลง หรือใช้ ✦ AI / สร้างเอง</Txt> : null}
    <Txt muted size={12.5}>ค้นจากคลังอาหารกว่า 12,000 รายการ (ไทย + อังกฤษ) และเมนูของฉัน · พิมพ์หลายคำได้ เช่น "ข้าว ไก่" · แตะดาวเพื่อเก็บเป็นเมนูโปรด</Txt>
  </>;
}

function Favorites({ onPick, busy, onMaking }: { onPick: (i: NewItem) => void; busy: boolean; onMaking?: (on: boolean) => void }) {
  const fav = useFavIds();
  const [pick, setPick] = useState<Food | null>(null);
  const list = useFavFoods(fav.ids);
  const [making, setMaking_] = useState(false);
  const setMaking = (on: boolean) => { setMaking_(on); onMaking?.(on); };
  useEffect(() => () => onMaking?.(false), []);   // leaving this tab brings the meal picker back
  const [made, setMade] = useState('');
  const [editing, setEditing] = useState<Food | null>(null);
  if (editing) return <FavEdit f={editing} onDone={(t) => { setEditing(null); if (t) { setMade(t); fav.reload(); } }} />;
  if (pick) return <Portion f={pick} onAdd={onPick} onBack={() => setPick(null)} busy={busy} />;
  if (making) return <>
    <Txt bold>สร้างเมนูของฉัน</Txt>
    <Custom saveOnly busy={false} onSave={() => {}} onCreated={n => { setMaking(false); setMade(`บันทึก "${n}" เป็นเมนูโปรดแล้ว · แตะเพื่อเพิ่มลงมื้อนี้`); fav.reload(); }} />
    <Btn kind="ghost" label="ยกเลิก" onPress={() => setMaking(false)} />
  </>;
  if (list === null) return <Txt muted>กำลังโหลด…</Txt>;
  return <>
    {made ? <Notice text={made} kind="ok" /> : null}
    {list.length ? <FoodList foods={list} onPick={setPick} fav={fav} onEdit={f => { setMade(''); setEditing(f); }} />
      : <Txt muted>ยังไม่มีเมนูโปรด · สร้างเมนูที่กินประจำเก็บไว้ได้เลย หรือตอนค้นหาแตะรูปดาวข้างอาหาร</Txt>}
    <Btn kind="ghost" icon="plus" label="สร้างเมนูของฉัน" onPress={() => { setMaking(true); setMade(''); }} />
  </>;
}

/**
 * Edit a favourite. My own menus change in place; a library food is saved as my own copy (the library stays
 * the same for everyone) and the star moves to the copy.
 */
function FavEdit({ f, onDone }: { f: Food; onDone: (msg?: string) => void }) {
  const { profile } = useAuth();
  const byWeight = Number(f.serving_g) > 0;
  const mine = f.created_by === profile?.id;
  const [name, setName] = useState(f.name_th);
  const [per, setPer] = useState(byWeight ? String(f.serving_g) : '');
  const [unit, setUnit] = useState(f.unit || 'ที่');
  const [p, setP] = useState(String(f.protein_g)); const [c, setC_] = useState(String(f.carb_g)); const [fa, setFa] = useState(String(f.fat_g));
  const [kcal, setKcal] = useState(String(f.kcal));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const n = (v: string) => Number(String(v).replace(',', '.'));
  async function save() {
    const row: any = { name_th: name.trim(), kcal: Math.round(n(kcal)), protein_g: n(p), carb_g: n(c), fat_g: n(fa) };
    if (byWeight) row.serving_g = n(per); else row.unit = unit.trim() || 'ที่';
    if (!row.name_th) return setErr('ใส่ชื่ออาหาร');
    if (byWeight && !(row.serving_g > 0)) return setErr('ใส่น้ำหนักที่ค่าเหล่านี้อ้างอิง');
    if ([row.kcal, row.protein_g, row.carb_g, row.fat_g].some(v => !Number.isFinite(v) || v < 0)) return setErr('ตัวเลขไม่ถูกต้อง');
    setBusy(true); setErr('');
    if (mine) {
      const { error } = await supabase.from('foods').update(row).eq('id', f.id);
      setBusy(false);
      if (error) return setErr(thError(error));
      return onDone(`แก้ "${row.name_th}" แล้ว`);
    }
    const r = await supabase.from('foods').insert({ serving_g: byWeight ? row.serving_g : 0, unit: byWeight ? f.unit ?? null : row.unit, servings: f.servings ?? null,
      category: f.category ?? null, ...row, created_by: profile!.id }).select('id').single();
    if (r.error) { setBusy(false); return setErr(thError(r.error)); }
    await supabase.from('food_favorites').insert({ user_id: profile!.id, food_id: r.data.id });
    await supabase.from('food_favorites').delete().eq('user_id', profile!.id).eq('food_id', f.id);
    setBusy(false);
    onDone(`บันทึก "${row.name_th}" เป็นเมนูของฉันแล้ว`);
  }
  return <>
    <Txt bold>{`แก้ ${f.name_th}`}</Txt>
    {!mine ? <Txt muted size={13}>อาหารนี้มาจากคลังกลาง · จะบันทึกเป็นเมนูของคุณเอง แล้วย้ายดาวมาที่เมนูใหม่</Txt> : null}
    {err ? <Notice text={err} /> : null}
    <Field label="ชื่ออาหาร" value={name} onChangeText={setName} />
    {byWeight ? <Field label="ค่าด้านล่างต่อ (กรัม)" value={per} onChangeText={setPer} keyboardType="decimal-pad" />
      : <Field label="ค่าด้านล่างต่อ 1" value={unit} onChangeText={setUnit} placeholder="จาน / ชิ้น / ฟอง" />}
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ flex: 1 }}><Field label="โปรตีน g" value={p} onChangeText={setP} keyboardType="decimal-pad" /></View>
      <View style={{ flex: 1 }}><Field label="คาร์บ g" value={c} onChangeText={setC_} keyboardType="decimal-pad" /></View>
    </View>
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ flex: 1 }}><Field label="ไขมัน g" value={fa} onChangeText={setFa} keyboardType="decimal-pad" /></View>
      <View style={{ flex: 1 }}><Field label="kcal" value={kcal} onChangeText={setKcal} keyboardType="decimal-pad" /></View>
    </View>
    <Btn kind="ghost" icon="refresh-cw" label="คำนวณแคลจาก macro" onPress={() => setKcal(String(Math.round(n(p || '0') * 4 + n(c || '0') * 4 + n(fa || '0') * 9)))} />
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ flex: 1 }}><Btn kind="ghost" label="ยกเลิก" onPress={() => onDone()} /></View>
      <View style={{ flex: 1 }}><Btn label="บันทึก" onPress={save} loading={busy} /></View>
    </View>
  </>;
}

/** Things eaten in the last 30 days, newest first, one row per name: tap to add again, star to keep as a favourite */
function Recent({ onPick }: { onPick: (i: NewItem) => void }) {
  const { profile } = useAuth();
  const fav = useFavIds();
  const [list, setList] = useState<NewItem[] | null>(null);
  const [starring, setStarring] = useState<string | null>(null);
  useEffect(() => {
    if (!profile) return;
    supabase.from('meal_items').select('name,grams,kcal,protein_g,carb_g,fat_g,food_id,created_at').eq('user_id', profile.id)
      .gte('created_at', new Date(Date.now() - 30 * 86400000).toISOString()).order('created_at', { ascending: false }).limit(200)
      .then(({ data }) => {
        const seen = new Set<string>(), out: NewItem[] = [];
        ((data as any[]) ?? []).forEach(r => { if (!seen.has(r.name)) { seen.add(r.name); out.push({ ...r, from_ai: false, created_at: undefined } as any); } });
        setList(out.slice(0, 20));
      });
  }, [profile]);
  // AI / one-off items have no library entry yet: starring saves one (for this amount) and stars it
  async function star(i: NewItem) {
    if (i.food_id) { await fav.toggle(i.food_id); return; }
    setStarring(i.name);
    const g = i.grams ? Number(i.grams) : 0;
    const r = await supabase.from('foods').insert({ name_th: i.name, serving_g: g, kcal: i.kcal, protein_g: i.protein_g, carb_g: i.carb_g, fat_g: i.fat_g,
      created_by: profile!.id }).select('id').single();
    if (!r.error) {
      await supabase.from('food_favorites').insert({ user_id: profile!.id, food_id: r.data.id });
      setList(l => (l ?? []).map(x => (x.name === i.name ? { ...x, food_id: r.data.id } : x)));
      fav.reload();
    }
    setStarring(null);
  }
  if (list === null) return <Txt muted>กำลังโหลด…</Txt>;
  if (!list.length) return <Txt muted>ยังไม่มีประวัติ 30 วันล่าสุด</Txt>;
  return (
    <View>
      {list.map(i => {
        const on = !!i.food_id && fav.ids.has(i.food_id);
        return (
          <View key={i.name} style={{ flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: C.line }}>
            <Pressable accessibilityRole="button" onPress={() => onPick({ ...i })} style={({ pressed }) => ({ flex: 1, paddingVertical: 12, opacity: pressed ? 0.6 : 1 })}>
              <Txt>{i.name}{i.grams ? ` · ${fmt1(Number(i.grams))} g` : ''}</Txt>
              <Txt muted size={13}>{macroLine(i)}</Txt>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={on ? `เอา ${i.name} ออกจากเมนูโปรด` : `เพิ่ม ${i.name} เป็นเมนูโปรด`}
              disabled={starring === i.name} onPress={() => star(i)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: starring === i.name ? 0.4 : 1 }}>
              <Icon name="star" size={20} color={on ? C.cautionFg : C.muted} />
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

const UNITS = ['กรัม', 'มล.', 'ขวด', 'กล่อง', 'ชิ้น', 'อัน', 'ถ้วย', 'ช้อน'];

/**
 * Own menu from a nutrition label: the label's amount and macros, then how much was really eaten
 * (e.g. label per 100 g, ate 150 g → ×1.5). Calories: typed from the label, or worked out from the macros (4 / 4 / 9).
 */
function Custom({ onSave, busy, saveOnly, onCreated }: { onSave: (i: NewItem) => void; busy: boolean; saveOnly?: boolean; onCreated?: (name: string) => void }) {
  const { profile } = useAuth();
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('กรัม');
  const [per, setPer] = useState('100');          // label: values are per this amount
  const [p, setP] = useState(''); const [c, setC_] = useState(''); const [f, setF] = useState('');
  const [kcal, setKcal] = useState('');            // label kcal; empty = from macros
  const [ate, setAte] = useState('');              // amount really eaten; empty = same as label
  const [keep, setKeep] = useState(true);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const num = (v: string) => v.replace(/[^\d.]/g, '');
  const macroKcal = Math.round(Number(p || 0) * 4 + Number(c || 0) * 4 + Number(f || 0) * 9);
  const labelKcal = kcal !== '' ? Number(kcal) : macroKcal;
  const perN = Number(per) || 0, ateN = ate !== '' ? Number(ate) : perN;
  const ratio = perN > 0 ? ateN / perN : 1;
  const out = { kcal: Math.round(labelKcal * ratio), protein_g: +(Number(p || 0) * ratio).toFixed(1), carb_g: +(Number(c || 0) * ratio).toFixed(1), fat_g: +(Number(f || 0) * ratio).toFixed(1) };

  async function go() {
    if (!name.trim()) { setErr('ใส่ชื่อเมนู'); return; }
    if (!perN) { setErr('ใส่ปริมาณตามฉลาก'); return; }
    if (!labelKcal) { setErr('ใส่แคลอรี หรือโปรตีน คาร์บ ไขมันอย่างน้อย 1 ช่อง'); return; }
    const grams = unit === 'กรัม' || unit === 'มล.';
    let foodId: string | null = null;
    if (saveOnly) {
      setSaving(true); setErr('');
      const nm = grams ? name.trim() : `${name.trim()} (${fmt1(perN)} ${unit})`;
      const r = await supabase.from('foods').insert({ name_th: nm, serving_g: grams ? perN : 0,
        kcal: labelKcal, protein_g: Number(p || 0), carb_g: Number(c || 0), fat_g: Number(f || 0), created_by: profile!.id }).select('id').single();
      if (!r.error) await supabase.from('food_favorites').insert({ user_id: profile!.id, food_id: r.data.id });
      setSaving(false);
      if (r.error) { setErr(thError(r.error)); return; }
      onCreated?.(nm); return;
    }
    if (keep) {
      // saved per the label amount; weight-based units can be scaled later by grams
      const r = await supabase.from('foods').insert({ name_th: grams ? name.trim() : `${name.trim()} (${fmt1(perN)} ${unit})`, serving_g: grams ? perN : 0,
        kcal: labelKcal, protein_g: Number(p || 0), carb_g: Number(c || 0), fat_g: Number(f || 0), created_by: profile!.id }).select('id').single();
      if (!r.error) { foodId = r.data.id; await supabase.from('food_favorites').insert({ user_id: profile!.id, food_id: foodId }); }
    }
    onSave({ name: `${name.trim()} ${fmt1(ateN)} ${unit}`, grams: grams ? ateN : null, ...out, from_ai: false, food_id: foodId });
  }

  return <>
    {err ? <Notice text={err} /> : null}
    <Field label="ชื่อเมนู" value={name} onChangeText={setName} placeholder="เช่น นมจืด, ข้าวกล่องอกไก่ของแม่" />

    <Txt bold size={14}>ตามฉลาก</Txt>
    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
      <View style={{ flex: 1 }}><Field label="ค่าต่อ" value={per} onChangeText={v => setPer(num(v))} keyboardType="decimal-pad" /></View>
      <View style={{ flex: 1 }}><Select label="หน่วย" value={unit} options={UNITS.map(u => ({ v: u, t: u }))} onChange={setUnit} /></View>
    </View>
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <View style={{ flex: 1 }}><Field label="โปรตีน g" value={p} onChangeText={v => setP(num(v))} keyboardType="decimal-pad" /></View>
      <View style={{ flex: 1 }}><Field label="คาร์บ g" value={c} onChangeText={v => setC_(num(v))} keyboardType="decimal-pad" /></View>
      <View style={{ flex: 1 }}><Field label="ไขมัน g" value={f} onChangeText={v => setF(num(v))} keyboardType="decimal-pad" /></View>
    </View>
    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
      <View style={{ flex: 1 }}><Field label="แคลอรี (kcal)" value={kcal} onChangeText={v => setKcal(num(v))} keyboardType="decimal-pad" placeholder={macroKcal ? `${macroKcal} จาก Macro` : 'ตามฉลาก'} /></View>
      <Btn kind="ghost" label="คำนวณจาก Macro" onPress={() => setKcal(macroKcal ? String(macroKcal) : '')} style={{ minHeight: 48 }} />
    </View>
    <Txt muted size={12.5}>ว่างไว้ = ใช้ค่าจาก Macro (โปรตีน×4 + คาร์บ×4 + ไขมัน×9) · ฉลากบอกแคลไว้ก็กรอกตามฉลาก</Txt>

    {saveOnly ? <>
      <Txt muted size={12.5}>{`${labelKcal.toLocaleString('en-US')} kcal · P ${fmt1(Number(p || 0))} C ${fmt1(Number(c || 0))} F ${fmt1(Number(f || 0))} ต่อ ${fmt1(perN)} ${unit} · ตอนเพิ่มลงมื้อ ค่อยเลือกปริมาณที่กินจริง`}</Txt>
      <Btn icon="star" label="บันทึกเป็นเมนูโปรด" onPress={go} loading={saving} />
    </> : <>
    <Field label={`กินจริง (${unit})`} value={ate} onChangeText={v => setAte(num(v))} keyboardType="decimal-pad" placeholder={per ? `${per} = ตามฉลาก` : ''} />
    <View style={{ padding: 12, borderRadius: R.field, backgroundColor: C.surface2, gap: 2 }}>
      <Txt bold>{out.kcal.toLocaleString('en-US')} kcal · P {fmt1(out.protein_g)} C {fmt1(out.carb_g)} F {fmt1(out.fat_g)}</Txt>
      <Txt muted size={13}>{perN && ateN !== perN ? `กิน ${fmt1(ateN)} ${unit} จากฉลาก ${fmt1(perN)} ${unit} = ×${fmt1(ratio)}` : 'ตามฉลาก 1 ส่วน'}</Txt>
    </View>
    <Toggle label="เก็บเป็นเมนูโปรด" value={keep} onChange={setKeep} hint="ครั้งหน้ากดจาก เมนูโปรด แล้วกรอกปริมาณที่กินได้เลย" />
    <Btn label="เพิ่ม" onPress={go} loading={busy} />
    </>}
  </>;
}

type AiItem = { name: string; amount: number; unit: string; grams: number | null; kcal: number; protein_g: number; carb_g: number; fat_g: number };

/** Type what you ate in plain words; the AI turns it into items with calories and macros */
/**
 * Open the camera / photo picker. The input is put in the page while it is open: on iPhone Safari a detached
 * input sometimes never reports the chosen photo, which is why it needed a second tap.
 */
function choosePhoto(camera: boolean): Promise<File | null> {
  return new Promise(res => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*';
    if (camera) (input as any).capture = 'environment';   // without it iPhone opens the photo library
    input.style.cssText = 'position:fixed;left:-9999px;opacity:0';
    document.body.appendChild(input);
    let done = false;
    const finish = (f: File | null) => { if (done) return; done = true; input.remove(); res(f); };
    input.onchange = () => finish(input.files?.[0] ?? null);
    input.addEventListener('cancel', () => finish(null));
    input.click();
  });
}

/** Shrink to ≤768 px JPEG before it goes to the AI: about 4× smaller to upload than the old 1024 px, still plenty for food */
async function shrinkPhoto(file: File): Promise<{ b64: string; preview: string }> {
  const MAX = 768;
  let src: CanvasImageSource, w: number, h: number, url: string | null = null;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as any);   // decodes off the main thread
    src = bmp; w = bmp.width; h = bmp.height;
  } catch {
    url = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = document.createElement('img'); i.onload = () => ok(i); i.onerror = bad; i.src = url!; });
    src = img; w = img.naturalWidth; h = img.naturalHeight;
  }
  const k = Math.min(1, MAX / Math.max(w, h));
  const cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
  cv.getContext('2d')!.drawImage(src, 0, 0, cv.width, cv.height);
  if (url) URL.revokeObjectURL(url);
  const preview = cv.toDataURL('image/jpeg', 0.72);
  return { b64: preview.split(',')[1], preview };
}

function AiText({ onSave, busy, photo, picker }: { onSave: (i: NewItem) => void; busy: boolean; photo?: boolean; picker?: ReactNode }) {
  const [q, setQ] = useState('');
  const [pic, setPic] = useState<{ b64: string; preview: string } | null>(null);
  const [items, setItems] = useState<AiItem[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [asking, setAsking] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  async function ask(img = pic) {
    if (photo ? !img?.b64 : !q.trim()) { setErr(photo ? 'ถ่ายหรือเลือกรูปอาหารก่อน' : 'พิมพ์สิ่งที่กิน เช่น ข้าวสวย 100 กรัม'); return; }
    setAsking(true); setErr(''); setItems(null); setEditing(null);
    const { data, error } = await supabase.functions.invoke('food-ai', { body: photo ? { q: q.trim(), image: img!.b64, media_type: 'image/jpeg' } : { q: q.trim() } });
    setAsking(false);
    let code = data?.error as string | undefined;
    if (error) { try { code = (await (error as any).context.json()).error; } catch { code = 'ai_failed'; } }
    if (code) {
      setErr(code === 'ai_not_configured' ? 'AI ยังไม่เปิดใช้ (ผู้ดูแลยังไม่ได้ใส่คีย์) · ใช้ "ค้นหา" หรือ "สร้างเอง" ไปก่อน'
        : code === 'daily_limit' ? 'ใช้ AI ครบ 50 ครั้งของวันนี้แล้ว · พรุ่งนี้ใช้ได้ใหม่'
        : code === 'ai_bad_output' ? (photo ? 'AI อ่านรูปนี้ไม่ออก ลองถ่ายใกล้ขึ้น หรือพิมพ์บอกเพิ่มว่ากินอะไร' : 'AI ไม่เข้าใจข้อความนี้ ลองพิมพ์ชื่ออาหารกับปริมาณ')
        : 'AI ตอบไม่ได้ตอนนี้ ลองใหม่อีกครั้ง');
      return;
    }
    setItems((data?.items as AiItem[]) ?? []); setNote(data?.note ?? null);
  }
  async function pick(camera: boolean) {
    if (Platform.OS !== 'web') { setErr('ถ่ายรูปได้บนเว็บก่อน แอปมือถือกำลังทำ'); return; }
    const file = await choosePhoto(camera);
    if (!file) return;
    setErr(''); setItems(null); setAsking(true);
    setPic({ b64: '', preview: URL.createObjectURL(file) });          // show the photo right away
    try { const p = await shrinkPhoto(file); setPic(p); ask(p); }
    catch { setAsking(false); setErr('เปิดรูปนี้ไม่ได้ ลองเลือกรูปอื่น'); }
  }
  const toItem = (i: AiItem): NewItem => ({ name: `${i.name}${i.amount ? ` ${fmt1(i.amount)} ${i.unit}` : ''}`, grams: i.grams, kcal: i.kcal,
    protein_g: i.protein_g, carb_g: i.carb_g, fat_g: i.fat_g, from_ai: true, food_id: null });
  return <>
    {err ? <Notice text={err} /> : null}
    {photo ? <>
      <Field label="บอก AI ว่าในรูปมีอะไร (ไม่บังคับ)" value={q} onChangeText={setQ} multiline maxLength={500}
        placeholder="เช่น ข้าวสวย 150 g, อกไก่ย่าง 120 g, ไข่ต้ม 2 ฟอง · กินไปครึ่งจาน" style={{ minHeight: 72, textAlignVertical: 'top', paddingVertical: 12 }}
        hint={pic ? 'แก้ข้อความแล้วกด "ให้ AI ดูรูปอีกครั้ง"' : 'พิมพ์ก่อนแล้วค่อยถ่ายหรือเลือกรูป AI จะใช้ข้อความนี้ประกอบ · ไม่พิมพ์ก็ได้'} />
      {pic ? <Image source={{ uri: pic.preview }} accessibilityLabel="รูปอาหารที่เลือก" style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: R.field, backgroundColor: C.surface2 }} resizeMode="cover" /> : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Btn kind={pic ? 'ghost' : 'primary'} icon="camera" label={pic ? 'ถ่ายใหม่' : 'ถ่ายรูป'} onPress={() => pick(true)} style={{ flex: 1 }} />
        <Btn kind="ghost" icon="image" label="เลือกจากอัลบั้ม" onPress={() => pick(false)} style={{ flex: 1 }} />
      </View>
      {pic?.b64 || asking ? <Btn icon="sparkles" label={asking ? 'AI กำลังดูรูป… (ราว 5 วินาที)' : 'ให้ AI ดูรูปอีกครั้ง'} onPress={() => ask()} loading={asking} /> : null}
    </> : <>
      <Field label="กินอะไรไป" value={q} onChangeText={setQ} placeholder="เช่น ข้าวสวย 100 กรัม, ผัดกะเพราหมูสับ 1 จาน" autoFocus onSubmitEditing={() => ask()} returnKeyType="search" />
      <Btn icon="sparkles" label={asking ? 'AI กำลังคำนวณ…' : 'ให้ AI คำนวณ'} onPress={() => ask()} loading={asking} />
    </>}
    {items && !items.length ? <Txt muted>{note || 'AI ไม่เจออาหารในข้อความนี้'}</Txt> : null}
    {items?.length ? picker ?? null : null}
    {(items ?? []).map((i, k) => editing === k ? (
      <AiEdit key={k} item={i} onCancel={() => setEditing(null)}
        onDone={(x) => { setItems(items!.map((y, j) => (j === k ? x : y))); setEditing(null); }} />
    ) : (
      <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: R.field, backgroundColor: C.surface2 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt bold>{i.name}{i.amount ? ` · ${fmt1(i.amount)} ${i.unit}` : ''}</Txt>
          <Txt muted size={13}>{macroLine(i)}{i.grams ? ` · ~${Math.round(i.grams)} g` : ''}</Txt>
        </View>
        <Btn kind="ghost" label="แก้ไข" onPress={() => setEditing(k)} style={{ minHeight: 40 }} />
        <Btn label="เพิ่ม" onPress={() => onSave(toItem(i))} loading={busy} style={{ minHeight: 40 }} />
      </View>
    ))}
    {items && items.length > 1 ? <Btn kind="ghost" label={`เพิ่มทั้งหมด (${items.length})`} onPress={async () => { for (const i of items) await onSave(toItem(i)); }} /> : null}
    {items?.length ? <Txt muted size={12.5}>{note ? `${note} · ` : ''}ค่าประมาณจาก AI ตรวจดูก่อนเพิ่ม</Txt> : null}
  </>;
}


/**
 * Edit before adding (or after): two parts, like a nutrition label.
 * 1) the nutrition values and the amount they are for (from the label, the library or the AI),
 * 2) how much was really eaten: every value is scaled by eaten ÷ label amount.
 */
function AiEdit({ item, onDone, onCancel }: { item: AiItem; onDone: (i: AiItem) => void; onCancel: () => void }) {
  const s = (n: number | null | undefined) => (n == null ? '' : String(Math.round(n * 10) / 10));
  const base = item.amount || 1;
  const [name, setName] = useState(item.name);
  const [per, setPer] = useState(s(base));
  const [unit, setUnit] = useState(item.unit || 'ที่');
  const [kcal, setKcal] = useState(s(item.kcal));
  const [p, setP] = useState(s(item.protein_g)); const [c, setC_] = useState(s(item.carb_g)); const [f, setF] = useState(s(item.fat_g));
  const [ate, setAte] = useState(s(base));
  const num = (v: string) => v.replace(/[^\d.]/g, '');
  const macroKcal = Math.round(Number(p || 0) * 4 + Number(c || 0) * 4 + Number(f || 0) * 9);
  const perN = Number(per) || 0, ateN = ate !== '' ? Number(ate) || 0 : perN;
  const k = perN > 0 ? ateN / perN : 1;
  const r1 = (x: number) => Math.round(x * 10) / 10;
  const out = { kcal: Math.round(Number(kcal || 0) * k), protein_g: r1(Number(p || 0) * k), carb_g: r1(Number(c || 0) * k), fat_g: r1(Number(f || 0) * k) };
  const byWeight = unit === 'กรัม' || unit === 'g' || unit === 'มล.';
  // grams eaten: the amount itself for weight units, otherwise the original grams scaled
  const grams = byWeight ? ateN : item.grams != null ? Math.round(item.grams * (ateN / base)) : null;
  return (
    <View style={{ gap: 10, padding: 12, borderRadius: R.field, backgroundColor: C.surface2, borderWidth: 1, borderColor: C.accent }}>
      <Field label="ชื่อ" value={name} onChangeText={setName} />

      <Txt bold size={14}>โภชนาการ (ตามฉลาก / ฐานข้อมูล)</Txt>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}><Field label="ค่าต่อ" value={per} onChangeText={v => setPer(num(v))} keyboardType="decimal-pad" /></View>
        <View style={{ flex: 1 }}><Field label="หน่วย" value={unit} onChangeText={setUnit} /></View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}><Field label="โปรตีน g" value={p} onChangeText={v => setP(num(v))} keyboardType="decimal-pad" /></View>
        <View style={{ flex: 1 }}><Field label="คาร์บ g" value={c} onChangeText={v => setC_(num(v))} keyboardType="decimal-pad" /></View>
        <View style={{ flex: 1 }}><Field label="ไขมัน g" value={f} onChangeText={v => setF(num(v))} keyboardType="decimal-pad" /></View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}><Field label="แคลอรี (kcal)" value={kcal} onChangeText={v => setKcal(num(v))} keyboardType="decimal-pad" /></View>
        <Btn kind="ghost" label="คำนวณจาก Macro" onPress={() => setKcal(String(macroKcal))} style={{ minHeight: 48 }} />
      </View>

      <Txt bold size={14}>กินจริง</Txt>
      <Field label={`ปริมาณที่กิน (${unit || 'ที่'})`} value={ate} onChangeText={v => setAte(num(v))} keyboardType="decimal-pad" placeholder={per} />
      <View style={{ padding: 12, borderRadius: R.field, backgroundColor: C.surface, gap: 2 }}>
        <Txt bold>{`${out.kcal.toLocaleString('en-US')} kcal · P ${fmt1(out.protein_g)} C ${fmt1(out.carb_g)} F ${fmt1(out.fat_g)}`}</Txt>
        <Txt muted size={13}>{perN && ateN !== perN ? `กิน ${fmt1(ateN)} ${unit} จาก ${fmt1(perN)} ${unit} = ×${fmt1(r1(k))}` : 'เท่ากับค่าโภชนาการด้านบน'}</Txt>
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Btn kind="ghost" label="ยกเลิก" onPress={onCancel} style={{ flex: 1 }} />
        <Btn label="ใช้ค่านี้" onPress={() => onDone({ name: name.trim() || item.name, amount: ateN, unit: unit.trim(), grams, ...out })} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

/**
 * Step 1: we work out the daily calories from the person's details (Mifflin–St Jeor × activity, then the goal) — editable.
 * Step 2: how to split them: a preset eating style, or drag the carb / protein / fat ratio.
 */
function TargetForm({ current, onDone }: { current?: Target | null; onDone: (msg?: string) => void }) {
  const { profile } = useAuth();
  const [sex, setSex] = useState<'m' | 'f'>('m');
  const [age, setAge] = useState('30');
  const [height, setHeight] = useState('170');
  const [weight, setWeight] = useState('');
  const [act, setAct] = useState(1.375);
  const [goal, setGoal] = useState<'lose' | 'maintain' | 'gain'>((current?.goal as any) ?? 'lose');
  const [kcalTxt, setKcalTxt] = useState(current ? String(current.kcal) : '');
  const [edited, setEdited] = useState(!!current);
  const [split, setSplit] = useState<Split>(() => {
    if (current?.kcal && current.protein_g && current.carb_g && current.fat_g) {
      const c = Math.round(current.carb_g * 4 / current.kcal * 100), p = Math.round(current.protein_g * 4 / current.kcal * 100);
      return { c, p, f: Math.max(5, 100 - c - p) };
    }
    return STYLES[0].s;
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!profile) return;
    supabase.from('body_measurements').select('weight_kg').eq('user_id', profile.id).not('weight_kg', 'is', null).order('measured_on', { ascending: false }).limit(1)
      .then(({ data }) => { const w = (data as any)?.[0]?.weight_kg; if (w) setWeight(String(w)); });
  }, [profile]);

  const ok = Number(age) > 10 && Number(height) > 100 && Number(weight) > 25;
  const calc = ok ? calcTarget({ sex, age: Number(age), height: Number(height), weight: Number(weight), activity: act, goal, style: 'balanced' }) : null;
  // the calculated number follows the inputs until the person types their own
  useEffect(() => { if (calc && !edited) setKcalTxt(String(calc.kcal)); }, [calc?.kcal, edited]);
  const kcal = Number(kcalTxt) || 0;
  const g = gramsOf(kcal, split);

  async function save() {
    if (!(kcal >= 800 && kcal <= 6000)) { setErr('แคลอรีต่อวันควรอยู่ระหว่าง 800–6,000'); return; }
    setBusy(true);
    const st = STYLES.find(x => x.s.c === split.c && x.s.p === split.p && x.s.f === split.f);
    const { error } = await supabase.from('nutrition_targets').insert({
      user_id: profile!.id, set_by: profile!.id, goal, style: st?.db ?? 'custom', kcal, protein_g: g.p, carb_g: g.c, fat_g: g.f,
      note: st ? st.t : `กำหนดเอง C${split.c} P${split.p} F${split.f}`,
    });
    setBusy(false);
    if (error) { setErr(thError(error)); return; }
    onDone(`ตั้งเป้า ${kcal.toLocaleString('en-US')} kcal · คาร์บ ${g.c} โปรตีน ${g.p} ไขมัน ${g.f} ก.`);
  }

  return (
    <Card>
      <H size={17}>ตั้งเป้าหมาย</H>
      {err ? <Notice text={err} /> : null}
      <Txt bold size={14}>1. แคลอรีต่อวัน</Txt>
      <Chips label="เพศ" options={[{ v: 'm', t: 'ชาย' }, { v: 'f', t: 'หญิง' }]} value={sex} onChange={setSex} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}><Field label="อายุ" value={age} onChangeText={v => setAge(v.replace(/\D/g, ''))} keyboardType="number-pad" /></View>
        <View style={{ flex: 1 }}><Field label="สูง (ซม.)" value={height} onChangeText={v => setHeight(v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" /></View>
        <View style={{ flex: 1 }}><Field label="หนัก (กก.)" value={weight} onChangeText={v => setWeight(v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" /></View>
      </View>
      <Select label="ออกกำลังกาย" value={String(act)} options={ACTIVITY.map(a => ({ v: String(a.v), t: a.t }))} onChange={v => setAct(Number(v))} />
      <Chips label="เป้าหมาย" options={[{ v: 'lose', t: 'ลดไขมัน' }, { v: 'maintain', t: 'คงที่' }, { v: 'gain', t: 'เพิ่มกล้าม' }]} value={goal} onChange={setGoal} />
      {calc ? <Txt muted size={13}>ร่างกายใช้พลังงานราว {calc.tdee.toLocaleString('en-US')} kcal/วัน (TDEE) · {goal === 'lose' ? 'ลด 500' : goal === 'gain' ? 'เพิ่ม 300' : 'เท่าเดิม'} ตามเป้าหมาย</Txt>
        : <Txt muted size={13}>ใส่อายุ ส่วนสูง น้ำหนัก เพื่อให้ระบบคำนวณ</Txt>}
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}><Field label="เป้าแคลอรีต่อวัน (แก้เองได้)" value={kcalTxt} onChangeText={v => { setKcalTxt(v.replace(/\D/g, '')); setEdited(true); }} keyboardType="number-pad" /></View>
        {calc && edited && Number(kcalTxt) !== calc.kcal ? <Btn kind="ghost" label={`ใช้ ${calc.kcal}`} onPress={() => { setEdited(false); setKcalTxt(String(calc.kcal)); }} style={{ minHeight: 48 }} /> : null}
      </View>

      <Txt bold size={14} style={{ marginTop: 8 }}>2. แนวทางการกิน</Txt>
      <MacroSplit kcal={kcal} value={split} onChange={setSplit} />

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Btn kind="ghost" label="รีเซ็ต" onPress={() => { setSplit(STYLES[0].s); setEdited(false); if (calc) setKcalTxt(String(calc.kcal)); }} />
        <Btn label="บันทึกเป้า" onPress={save} loading={busy} style={{ flex: 1 }} />
      </View>
      <Btn kind="ghost" label="ยกเลิก" onPress={() => onDone()} />
    </Card>
  );
}

const MEAL_IDEAS = ['ของว่างเช้า', 'ของว่างบ่าย', 'ก่อนเทรน', 'หลังเทรน', 'มื้อดึก'];
/** Name a new meal for the day: a quick pick or your own words */
function AddMealName({ taken, onAdd, onCancel }: { taken: string[]; onAdd: (n: string) => void; onCancel: () => void }) {
  const [v, setV] = useState('');
  const ideas = MEAL_IDEAS.filter(n => !taken.includes(n));
  return (
    <View style={{ gap: 10, paddingVertical: 12 }}>
      <Txt bold>เพิ่มมื้อ</Txt>
      {ideas.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {ideas.map(n => (
          <Pressable key={n} accessibilityRole="button" onPress={() => onAdd(n)}
            style={{ paddingVertical: 8, paddingHorizontal: 14, borderRadius: R.pill, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface2 }}>
            <Txt size={14}>{n}</Txt>
          </Pressable>
        ))}
      </View> : null}
      <Field label="หรือตั้งชื่อเอง" value={v} onChangeText={setV} maxLength={30} placeholder="เช่น ของว่าง 2" onSubmitEditing={() => onAdd(v)} returnKeyType="done"
        error={v.trim() && taken.includes(v.trim()) ? 'มีมื้อนี้แล้ว · จะเพิ่มอาหารเข้ามื้อเดิม' : undefined} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}><Btn kind="ghost" label="ยกเลิก" onPress={onCancel} /></View>
        <View style={{ flex: 1 }}><Btn label="เพิ่ม" onPress={() => onAdd(v)} disabled={!v.trim()} /></View>
      </View>
    </View>
  );
}
