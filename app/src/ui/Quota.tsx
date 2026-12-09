import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { supabase, thError } from '../lib/supabase';
import { fmt1, type Target, type Totals } from '../lib/me';
import { C, R } from '../lib/theme';
import { Btn, Card, Chips, ConfirmBtn, Field, H, Notice, Txt } from './index';
import { Icon } from './Icon';

type Cat = 'carb' | 'protein' | 'fat';
export type Staple = { id: string; name: string; unit: string; per_qty: number; kcal: number; protein_g: number; carb_g: number; fat_g: number; cat: Cat | null; position: number };

const SHOW = 5;   // foods per group before "see more"; the most eaten first
const CATS: { k: Cat; t: string; field: 'carb_g' | 'protein_g' | 'fat_g'; tot: keyof Totals; tgt: 'carb_g' | 'protein_g' | 'fat_g'; color: () => string }[] = [
  { k: 'carb', t: 'คาร์บ', field: 'carb_g', tot: 'c', tgt: 'carb_g', color: () => C.carb },
  { k: 'protein', t: 'โปรตีน', field: 'protein_g', tot: 'p', tgt: 'protein_g', color: () => C.protein },
  { k: 'fat', t: 'ไขมัน', field: 'fat_g', tot: 'f', tgt: 'fat_g', color: () => C.fat },
];
/** The group a staple belongs to: the one set by hand, otherwise its biggest macro in grams */
export const catOf = (s: Staple): Cat => s.cat ?? (s.carb_g >= s.protein_g && s.carb_g >= s.fat_g ? 'carb' : s.protein_g >= s.fat_g ? 'protein' : 'fat');

/** How much of a staple fills `need` grams of a macro, rounded to something you can actually eat */
export function amountFor(s: Staple, field: 'carb_g' | 'protein_g' | 'fat_g', need: number): { text: string; kcal: number } | null {
  const per = Number(s[field]) / Number(s.per_qty);
  if (!(per > 0)) return null;
  let q = need / per;
  if (s.unit === 'g') q = Math.max(10, Math.round(q / 10) * 10);
  else q = Math.max(0.5, Math.round(q * 2) / 2);
  const kcal = Math.round((Number(s.kcal) / Number(s.per_qty)) * q);
  return { text: `${s.unit === 'g' ? q.toLocaleString('en-US') : fmt1(q)} ${s.unit}`, kcal };
}

/**
 * "โควตาที่เหลือ": for carbs, protein and fat still left today, how much of each everyday food would fill it
 * on its own (e.g. carbs 100 g left → rice ~350 g or bread ~7 slices). The list is the person's own, separate from favourites.
 */
export function Quota({ userId, eaten, target }: { userId: string; eaten: Totals; target: Target | null }) {
  const [list, setList] = useState<Staple[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [freq, setFreq] = useState<Record<string, number>>({});
  const [more, setMore] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    const { data } = await supabase.from('food_staples').select('*').eq('user_id', userId).order('position').order('created_at');
    setList(((data as any[]) ?? []).map(r => ({ ...r, per_qty: Number(r.per_qty), kcal: Number(r.kcal), protein_g: Number(r.protein_g), carb_g: Number(r.carb_g), fat_g: Number(r.fat_g) })));
  }, [userId]);
  useEffect(() => { load(); }, [load]);
  // how often each food was eaten in the last 60 days, so the usual ones come first
  useEffect(() => {
    const since = new Date(Date.now() - 60 * 864e5).toISOString();
    supabase.from('meal_items').select('name').eq('user_id', userId).gte('created_at', since).limit(3000).then(({ data }) => {
      const f: Record<string, number> = {};
      ((data as { name: string }[]) ?? []).forEach(r => { f[r.name] = (f[r.name] ?? 0) + 1; });
      setFreq(f);
    });
  }, [userId]);
  if (!list) return null;

  const head = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <H size={17} style={{ flex: 1 }}>โควตาที่เหลือวันนี้</H>
      <Pressable accessibilityRole="button" onPress={() => setEditing(!editing)} hitSlop={8}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, paddingHorizontal: 10, borderRadius: R.pill, backgroundColor: C.surface2 }}>
        <Icon name={editing ? 'check' : 'pencil'} size={14} color={C.accent} />
        <Txt bold size={13} style={{ color: C.accent }}>{editing ? 'เสร็จ' : 'แก้รายการ'}</Txt>
      </Pressable>
    </View>
  );

  if (editing) return <Card>{head}<StapleEditor userId={userId} list={list} reload={load} /></Card>;

  const rows = CATS.filter(c => target?.[c.tgt] != null);
  return (
    <Card>
      {head}
      {!target ? <Txt muted>ตั้งเป้าโปรตีน คาร์บ ไขมันก่อน (แตะการ์ดด้านบน) แล้วแอปจะบอกว่ายังกินอะไรได้อีกเท่าไร</Txt> : null}
      {target && !rows.length ? <Txt muted>เป้าตอนนี้มีแต่แคลอรี · ตั้งเป้าแบบแยกโปรตีน คาร์บ ไขมัน เพื่อดูโควตา</Txt> : null}
      {rows.map(c => {
        const left = Number(target![c.tgt]) - eaten[c.tot];
        const all = list.filter(s => catOf(s) === c.k).sort((a, b) => (freq[b.name] ?? 0) - (freq[a.name] ?? 0) || a.position - b.position);
        const foods = more[c.k] ? all : all.slice(0, SHOW);
        return (
          <View key={c.k} style={{ gap: 6, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.line }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.color() }} />
              <Txt bold style={{ flex: 1 }}>{c.t}</Txt>
              <Txt bold style={{ color: left < -0.5 ? C.badFg : left < 1 ? C.accent : C.fg, fontVariant: ['tabular-nums'] }}>
                {left < -0.5 ? `เกิน ${Math.round(-left)} g` : left < 1 ? 'ครบแล้ว' : `เหลือ ${Math.round(left)} g`}
              </Txt>
            </View>
            {left >= 1 ? (foods.length ? (
              <View style={{ gap: 4, paddingLeft: 18 }}>
                {foods.map(s => {
                  const a = amountFor(s, c.field, left);
                  return a ? (
                    <View key={s.id} style={{ flexDirection: 'row', gap: 8, alignItems: 'baseline' }}>
                      <Txt size={14.5} style={{ flex: 1 }} numberOfLines={1}>{s.name}</Txt>
                      <Txt bold size={14.5} style={{ fontVariant: ['tabular-nums'] }}>{`~${a.text}`}</Txt>
                      <Txt muted size={12.5} style={{ width: 70, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{`${a.kcal} kcal`}</Txt>
                    </View>
                  ) : null;
                })}
                {all.length > SHOW ? (
                  <Pressable accessibilityRole="button" onPress={() => setMore({ ...more, [c.k]: !more[c.k] })} hitSlop={6}>
                    <Txt bold size={13.5} style={{ color: C.accent }}>{more[c.k] ? 'ย่อ' : `ดูอีก ${all.length - SHOW} อย่าง`}</Txt>
                  </Pressable>
                ) : null}
              </View>
            ) : <Txt muted size={13.5} style={{ paddingLeft: 18 }}>ยังไม่มีอาหารหมวด{c.t}ในรายการ · กด "แก้รายการ" เพื่อเพิ่ม</Txt>) : null}
          </View>
        );
      })}
      {rows.length ? <Txt muted size={12.5}>ปริมาณคือถ้ากินอย่างนั้นอย่างเดียวให้ครบหมวดนั้น · เลือกอย่างใดอย่างหนึ่ง หรือแบ่งกินหลายอย่างก็ได้</Txt> : null}
    </Card>
  );
}

const num = (v: string) => { const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : NaN; };

function StapleEditor({ userId, list, reload }: { userId: string; list: Staple[]; reload: () => void }) {
  const [form, setForm] = useState<Staple | 'new' | null>(null);
  const [picking, setPicking] = useState(false);
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null);
  async function del(s: Staple) {
    const { error } = await supabase.from('food_staples').delete().eq('id', s.id);
    setMsg(error ? { t: thError(error), ok: false } : { t: `ลบ ${s.name} แล้ว`, ok: true }); reload();
  }
  if (picking) return <FavPicker userId={userId} list={list} onDone={(n) => { setPicking(false); if (n) setMsg({ t: `เพิ่มจากเมนูโปรด ${n} อย่าง`, ok: true }); reload(); }} />;
  if (form) return <StapleForm s={form === 'new' ? null : form} nextPos={(list[list.length - 1]?.position ?? 0) + 1}
    onDone={(t) => { setForm(null); if (t) { setMsg({ t, ok: true }); reload(); } }} />;
  return <>
    {msg ? <Notice text={msg.t} kind={msg.ok ? 'ok' : 'bad'} /> : null}
    <Txt muted size={13.5}>อาหารที่กินประจำ ใช้คำนวณโควตา · แยกจากเมนูโปรด</Txt>
    {CATS.map(c => {
      const foods = list.filter(s => catOf(s) === c.k);
      return (
        <View key={c.k} style={{ gap: 2 }}>
          <Txt bold size={13} style={{ color: c.color(), paddingTop: 6 }}>{c.t}</Txt>
          {foods.length ? foods.map(s => (
            <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: C.line }}>
              <Pressable accessibilityRole="button" onPress={() => setForm(s)} style={{ flex: 1, minWidth: 0 }}>
                <Txt bold size={14.5} numberOfLines={1}>{s.name}</Txt>
                <Txt muted size={12.5}>{`ต่อ ${fmt1(s.per_qty)} ${s.unit} · ${Math.round(s.kcal)} kcal · P ${fmt1(s.protein_g)} C ${fmt1(s.carb_g)} F ${fmt1(s.fat_g)}`}</Txt>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={`แก้ ${s.name}`} onPress={() => setForm(s)} style={{ padding: 8 }}><Icon name="pencil" size={16} color={C.muted} /></Pressable>
              <ConfirmBtn label="ลบ" confirmLabel="ยืนยันลบ" onConfirm={() => del(s)} />
            </View>
          )) : <Txt muted size={13}>–</Txt>}
        </View>
      );
    })}
    <Btn icon="star" label="เลือกจากเมนูโปรด" onPress={() => { setMsg(null); setPicking(true); }} />
    <Btn kind="ghost" icon="plus" label="เพิ่มเอง (กรอกค่าเอง)" onPress={() => setForm('new')} />
  </>;
}

function StapleForm({ s, nextPos, onDone }: { s: Staple | null; nextPos: number; onDone: (t: string | null) => void }) {
  const [name, setName] = useState(s?.name ?? '');
  const [pieces, setPieces] = useState(s ? s.unit !== 'g' : false);
  const [unit, setUnit] = useState(s && s.unit !== 'g' ? s.unit : '');
  const [per, setPer] = useState(String(s?.per_qty ?? 100));
  const [kcal, setKcal] = useState(s ? String(s.kcal) : '');
  const [p, setP] = useState(s ? String(s.protein_g) : '');
  const [c, setC] = useState(s ? String(s.carb_g) : '');
  const [f, setF] = useState(s ? String(s.fat_g) : '');
  const [cat, setCat] = useState<'auto' | Cat>(s?.cat ?? 'auto');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    const row = { name: name.trim(), unit: pieces ? unit.trim() : 'g', per_qty: num(per), kcal: num(kcal || '0'), protein_g: num(p || '0'), carb_g: num(c || '0'), fat_g: num(f || '0'), cat: cat === 'auto' ? null : cat };
    if (!row.name) return setErr('ใส่ชื่ออาหาร');
    if (pieces && !row.unit) return setErr('ใส่หน่วย เช่น ฟอง แผ่น สกู๊ป');
    if (!(row.per_qty > 0)) return setErr('ใส่ปริมาณที่ค่าเหล่านี้อ้างอิง');
    if ([row.kcal, row.protein_g, row.carb_g, row.fat_g].some(Number.isNaN)) return setErr('ตัวเลขไม่ถูกต้อง');
    setBusy(true);
    const { error } = s ? await supabase.from('food_staples').update(row).eq('id', s.id)
      : await supabase.from('food_staples').insert({ ...row, position: nextPos });
    setBusy(false);
    if (error) return setErr(thError(error));
    onDone(s ? `แก้ ${row.name} แล้ว` : `เพิ่ม ${row.name} แล้ว`);
  }

  return <>
    <Txt bold>{s ? `แก้ ${s.name}` : 'เพิ่มอาหารประจำ'}</Txt>
    {err ? <Notice text={err} kind="bad" /> : null}
    <Field label="ชื่ออาหาร" value={name} onChangeText={setName} placeholder="เช่น ข้าวสวย" />
    <Chips label="นับเป็น" options={[{ v: 'g', t: 'กรัม' }, { v: 'pc', t: 'ชิ้น / ฟอง / แผ่น' }]} value={pieces ? 'pc' : 'g'}
      onChange={v => { setPieces(v === 'pc'); setPer(v === 'pc' ? '1' : '100'); }} />
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ flex: 1 }}><Field label="ค่าด้านล่างต่อ" value={per} onChangeText={setPer} keyboardType="decimal-pad" /></View>
      {pieces ? <View style={{ flex: 1 }}><Field label="หน่วย" value={unit} onChangeText={setUnit} placeholder="ฟอง" /></View>
        : <View style={{ flex: 1, justifyContent: 'flex-end', paddingBottom: 14 }}><Txt muted>กรัม</Txt></View>}
    </View>
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ flex: 1 }}><Field label="โปรตีน g" value={p} onChangeText={setP} keyboardType="decimal-pad" /></View>
      <View style={{ flex: 1 }}><Field label="คาร์บ g" value={c} onChangeText={setC} keyboardType="decimal-pad" /></View>
    </View>
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ flex: 1 }}><Field label="ไขมัน g" value={f} onChangeText={setF} keyboardType="decimal-pad" /></View>
      <View style={{ flex: 1 }}><Field label="kcal" value={kcal} onChangeText={setKcal} keyboardType="decimal-pad" /></View>
    </View>
    <Btn kind="ghost" icon="refresh-cw" label="คำนวณแคลจาก macro" onPress={() => {
      const [pp, cc, ff] = [num(p || '0'), num(c || '0'), num(f || '0')];
      if ([pp, cc, ff].some(Number.isNaN)) return setErr('ตัวเลขโปรตีน คาร์บ ไขมันไม่ถูกต้อง');
      setErr(''); setKcal(String(Math.round(pp * 4 + cc * 4 + ff * 9)));
    }} />
    <Txt muted size={12.5}>โปรตีน 4 + คาร์บ 4 + ไขมัน 9 kcal ต่อกรัม</Txt>
    <Chips label="หมวด" options={[{ v: 'auto', t: 'อัตโนมัติ' }, { v: 'carb', t: 'คาร์บ' }, { v: 'protein', t: 'โปรตีน' }, { v: 'fat', t: 'ไขมัน' }]} value={cat} onChange={v => setCat(v as any)} />
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <Btn kind="ghost" label="ยกเลิก" onPress={() => onDone(null)} style={{ flex: 1 }} />
      <Btn label="บันทึก" onPress={save} loading={busy} style={{ flex: 1 }} />
    </View>
  </>;
}

type Fav = { id: string; name_th: string; serving_g: number; unit: string | null; kcal: number; protein_g: number; carb_g: number; fat_g: number };
/** A favourite food as a regular food: weight foods count in grams, the rest in their own portion */
function fromFav(f: Fav) {
  const g = Number(f.serving_g) > 0;
  return { name: f.name_th.slice(0, 80), unit: g ? 'g' : (f.unit || 'ที่').slice(0, 20), per_qty: g ? Number(f.serving_g) : 1,
    kcal: Number(f.kcal), protein_g: Number(f.protein_g), carb_g: Number(f.carb_g), fat_g: Number(f.fat_g) };
}

/** Tick favourites to put them in the list; ones already there are marked */
function FavPicker({ userId, list, onDone }: { userId: string; list: Staple[]; onDone: (added: number) => void }) {
  const [favs, setFavs] = useState<Fav[] | null>(null);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    (async () => {
      const { data: ids } = await supabase.from('food_favorites').select('food_id').eq('user_id', userId);
      const fid = ((ids as any[]) ?? []).map(x => x.food_id);
      if (!fid.length) { setFavs([]); return; }
      const { data } = await supabase.from('foods').select('id, name_th, serving_g, unit, kcal, protein_g, carb_g, fat_g').in('id', fid).order('name_th');
      setFavs((data as Fav[]) ?? []);
    })();
  }, [userId]);
  const have = new Set(list.map(s => s.name));
  async function add() {
    const rows = (favs ?? []).filter(f => pick.has(f.id)).map((f, i) => ({ ...fromFav(f), position: (list[list.length - 1]?.position ?? 0) + 1 + i }));
    if (!rows.length) return onDone(0);
    setBusy(true);
    const { error } = await supabase.from('food_staples').insert(rows);
    setBusy(false);
    if (error) return setErr(thError(error));
    onDone(rows.length);
  }
  return <>
    <Txt bold>เลือกจากเมนูโปรด</Txt>
    {err ? <Notice text={err} kind="bad" /> : null}
    {favs === null ? <Txt muted>กำลังโหลด…</Txt> : !favs.length ? <Txt muted>ยังไม่มีเมนูโปรด · ตอนค้นหาอาหาร แตะรูปดาวเพื่อเก็บเป็นเมนูโปรด</Txt> : (
      <View style={{ gap: 0 }}>
        {favs.map(f => {
          const inList = have.has(f.name_th), on = pick.has(f.id), x = fromFav(f), cat = catOf({ ...x, id: f.id, cat: null, position: 0 });
          return (
            <Pressable key={f.id} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: inList }} disabled={inList}
              onPress={() => { const n = new Set(pick); on ? n.delete(f.id) : n.add(f.id); setPick(n); }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: C.line, opacity: inList ? 0.5 : 1 }}>
              <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: on || inList ? C.accent : C.line, backgroundColor: on ? C.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                {on || inList ? <Icon name="check" size={14} color={on ? C.bg : C.accent} /> : null}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt bold size={14.5} numberOfLines={1}>{f.name_th}</Txt>
                <Txt muted size={12.5}>{`${inList ? 'อยู่ในรายการแล้ว · ' : ''}${CATS.find(c => c.k === cat)!.t} · ต่อ ${fmt1(x.per_qty)} ${x.unit} · ${Math.round(x.kcal)} kcal · P ${fmt1(x.protein_g)} C ${fmt1(x.carb_g)} F ${fmt1(x.fat_g)}`}</Txt>
              </View>
            </Pressable>
          );
        })}
      </View>
    )}
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ flex: 1 }}><Btn kind="ghost" label="ยกเลิก" onPress={() => onDone(0)} /></View>
      <View style={{ flex: 1 }}><Btn label={pick.size ? `เพิ่ม ${pick.size} อย่าง` : 'เพิ่ม'} onPress={add} loading={busy} disabled={!pick.size} /></View>
    </View>
  </>;
}
