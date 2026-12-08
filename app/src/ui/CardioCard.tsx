import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { supabase, thError } from '../lib/supabase';
import { thDate, todayISO } from '../lib/gym';
import { C, R } from '../lib/theme';
import { Btn, Card, Chips, ConfirmBtn, DateField, Field, H, Notice, Txt } from './index';
import { Icon } from './Icon';

type Round = { id: string; goal_min: number; started_at: string; ended_at: string | null };
type Log = { id: string; round_id: string; done_on: string; activity: string; minutes: number };

const ACTS = ['เดินเร็ว', 'เดินชัน', 'วิ่ง', 'ปั่นจักรยาน', 'เครื่องเดินวงรี', 'ว่ายน้ำ', 'กระโดดเชือก'];
const day = (ts: string) => thDate(ts.slice(0, 10));

/**
 * Cardio goal: minutes per round (usually a week). Log what you did and for how long; "reset" closes the
 * round (kept in history with its total) and starts a new one with the same goal.
 */
export function CardioCard({ userId }: { userId: string }) {
  const [rounds, setRounds] = useState<Round[] | null>(null);
  const [logs, setLogs] = useState<Log[]>([]);
  const [past, setPast] = useState<Record<string, number>>({});
  const [adding, setAdding] = useState(false);
  const [goalEdit, setGoalEdit] = useState(false);
  const [showHist, setShowHist] = useState(false);
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null);

  const load = useCallback(async () => {
    const { data: rs } = await supabase.from('cardio_rounds').select('*').eq('user_id', userId).order('started_at', { ascending: false }).limit(13);
    const list = (rs as Round[]) ?? [];
    setRounds(list);
    if (!list.length) { setLogs([]); setPast({}); return; }
    const { data: ls } = await supabase.from('cardio_logs').select('id, round_id, done_on, activity, minutes').in('round_id', list.map(r => r.id))
      .order('done_on', { ascending: false }).order('created_at', { ascending: false });
    const all = (ls as Log[]) ?? [];
    const open = list.find(r => !r.ended_at);
    setLogs(all.filter(l => l.round_id === open?.id));
    const sums: Record<string, number> = {};
    all.forEach(l => { sums[l.round_id] = (sums[l.round_id] ?? 0) + l.minutes; });
    setPast(sums);
  }, [userId]);
  useEffect(() => { load(); }, [load]);
  if (!rounds) return null;

  const open = rounds.find(r => !r.ended_at) ?? null;
  const closed = rounds.filter(r => r.ended_at);
  const done = logs.reduce((s, l) => s + l.minutes, 0);
  const say = (t: string, ok = true) => { setMsg({ t, ok }); load(); };

  async function reset() {
    const { error } = await supabase.rpc('cardio_reset');
    if (error) return say(thError(error), false);
    setAdding(false); say(`บันทึกรอบที่แล้ว (${done} / ${open!.goal_min} นาที) แล้วเริ่มรอบใหม่`);
  }
  async function del(l: Log) {
    const { error } = await supabase.from('cardio_logs').delete().eq('id', l.id);
    say(error ? thError(error) : `ลบ ${l.activity} ${l.minutes} นาที แล้ว`, !error);
  }

  if (!open || goalEdit) return (
    <Card>
      <H size={17}>เป้าคาร์ดิโอ</H>
      {!open ? <Txt muted>ตั้งเป้าว่าจะทำคาร์ดิโอกี่นาทีต่อรอบ (ส่วนใหญ่นับเป็นสัปดาห์) แล้วบันทึกทุกครั้งที่ทำ · ครบรอบกดรีเซ็ต ระบบเก็บผลไว้ให้</Txt> : null}
      <GoalForm current={open?.goal_min} onCancel={open ? () => setGoalEdit(false) : undefined} onDone={async (g) => {
        const { error } = open ? await supabase.from('cardio_rounds').update({ goal_min: g }).eq('id', open.id)
          : await supabase.from('cardio_rounds').insert({ goal_min: g });
        if (error) return say(thError(error), false);
        setGoalEdit(false); say(open ? `เปลี่ยนเป้าเป็น ${g} นาที` : `ตั้งเป้า ${g} นาทีแล้ว · เริ่มบันทึกได้เลย`);
      }} />
    </Card>
  );

  const pct = Math.min(100, (done / open.goal_min) * 100);
  const left = open.goal_min - done;
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <H size={17} style={{ flex: 1 }}>คาร์ดิโอรอบนี้</H>
        <Pressable accessibilityRole="button" onPress={() => setGoalEdit(true)} hitSlop={8}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, paddingHorizontal: 10, borderRadius: R.pill, backgroundColor: C.surface2 }}>
          <Icon name="pencil" size={14} color={C.accent} />
          <Txt bold size={13} style={{ color: C.accent }}>แก้เป้า</Txt>
        </Pressable>
      </View>
      {msg ? <Notice text={msg.t} kind={msg.ok ? 'ok' : 'bad'} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
        <Txt bold size={30} style={{ fontVariant: ['tabular-nums'] }}>{done.toLocaleString('en-US')}</Txt>
        <Txt muted>{`/ ${open.goal_min.toLocaleString('en-US')} นาที`}</Txt>
        <Txt bold size={14} style={{ marginLeft: 'auto', color: left <= 0 ? C.accent : C.fg }}>{left <= 0 ? 'ครบเป้าแล้ว' : `เหลือ ${left} นาที`}</Txt>
      </View>
      <View style={{ height: 10, borderRadius: R.pill, backgroundColor: C.surface2, overflow: 'hidden' }}>
        <View style={{ width: `${pct}%`, height: 10, borderRadius: R.pill, backgroundColor: C.accent }} />
      </View>
      <Txt muted size={13}>{`เริ่มรอบนี้ ${day(open.started_at)} · ทำไป ${logs.length} ครั้ง`}</Txt>

      {adding ? <AddLog roundId={open.id} onDone={(t) => { setAdding(false); if (t) say(t); }} />
        : <Btn icon="plus" label="บันทึกคาร์ดิโอ" onPress={() => { setMsg(null); setAdding(true); }} />}

      {logs.length ? (
        <View style={{ gap: 0 }}>
          {logs.map(l => (
            <View key={l.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line }}>
              <Txt muted size={13} style={{ width: 64 }}>{thDate(l.done_on)}</Txt>
              <Txt style={{ flex: 1 }} numberOfLines={1}>{l.activity}</Txt>
              <Txt bold style={{ fontVariant: ['tabular-nums'] }}>{`${l.minutes} นาที`}</Txt>
              <ConfirmBtn label="ลบ" confirmLabel="ยืนยันลบ" onConfirm={() => del(l)} />
            </View>
          ))}
        </View>
      ) : null}

      <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, gap: 6 }}>
        <ConfirmBtn label="รีเซ็ต · บันทึกรอบนี้แล้วเริ่มใหม่" confirmLabel={`ยืนยัน · เก็บผล ${done} / ${open.goal_min} นาที`} onConfirm={reset} />
        <Txt muted size={12.5}>รีเซ็ตเมื่อครบรอบ (เช่น ทุกวันจันทร์) · ผลรอบนี้เก็บไว้ในประวัติ เป้าเดิมใช้ต่อ</Txt>
      </View>

      {closed.length ? <>
        <Pressable accessibilityRole="button" onPress={() => setShowHist(!showHist)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 4 }}>
          <Txt bold size={14} style={{ flex: 1 }}>{`ประวัติรอบที่ผ่านมา (${closed.length})`}</Txt>
          <Icon name={showHist ? 'chevron-down' : 'chevron-right'} size={18} color={C.muted} />
        </Pressable>
        {showHist ? closed.map(r => {
          const m = past[r.id] ?? 0, hit = m >= r.goal_min;
          return (
            <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, borderTopWidth: 1, borderTopColor: C.line }}>
              <Txt muted size={13} style={{ flex: 1 }}>{`${day(r.started_at)} – ${day(r.ended_at!)}`}</Txt>
              <Txt bold style={{ fontVariant: ['tabular-nums'], color: hit ? C.accent : C.fg }}>{`${m} / ${r.goal_min} นาที`}</Txt>
              <Icon name={hit ? 'circle-check' : 'circle-x'} size={18} color={hit ? C.accent : C.muted} />
            </View>
          );
        }) : null}
      </> : null}
    </Card>
  );
}

function GoalForm({ current, onDone, onCancel }: { current?: number; onDone: (g: number) => void; onCancel?: () => void }) {
  const [v, setV] = useState(String(current ?? 150));
  const [err, setErr] = useState('');
  const go = () => { const n = Math.round(Number(v)); if (!(n >= 1 && n <= 10000)) return setErr('ใส่จำนวนนาที 1–10000'); onDone(n); };
  return <>
    <Chips label="เป้าที่นิยม" options={[{ v: '90', t: '90 นาที' }, { v: '150', t: '150 นาที' }, { v: '200', t: '200 นาที' }, { v: '300', t: '300 นาที' }]} value={v} onChange={setV} />
    <Field label="เป้าต่อรอบ (นาที)" value={v} onChangeText={setV} keyboardType="number-pad" error={err} hint="องค์การอนามัยโลกแนะนำอย่างน้อย 150 นาที/สัปดาห์ · ช่วงลดไขมันมักตั้ง 150–300" />
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {onCancel ? <View style={{ flex: 1 }}><Btn kind="ghost" label="ยกเลิก" onPress={onCancel} /></View> : null}
      <View style={{ flex: 1 }}><Btn label={current ? 'บันทึกเป้า' : 'เริ่มรอบแรก'} onPress={go} /></View>
    </View>
  </>;
}

function AddLog({ roundId, onDone }: { roundId: string; onDone: (t: string | null) => void }) {
  const [act, setAct] = useState('');
  const [min, setMin] = useState('');
  const [d, setD] = useState(todayISO());
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    const m = Math.round(Number(min));
    if (!act.trim()) return setErr('เลือกหรือพิมพ์ว่าทำอะไร');
    if (!(m >= 1 && m <= 1000)) return setErr('ใส่จำนวนนาที');
    setBusy(true);
    const { error } = await supabase.from('cardio_logs').insert({ round_id: roundId, activity: act.trim(), minutes: m, done_on: d });
    setBusy(false);
    if (error) return setErr(thError(error));
    onDone(`บันทึก ${act.trim()} ${m} นาที แล้ว`);
  }
  return <View style={{ gap: 10, backgroundColor: C.surface2, borderRadius: R.field, padding: 12 }}>
    {err ? <Notice text={err} kind="bad" /> : null}
    <Chips label="ทำอะไร" options={ACTS.map(a => ({ v: a, t: a }))} value={act} onChange={setAct} />
    <Field label="หรือพิมพ์เอง" value={act} onChangeText={setAct} placeholder="เช่น เต้นแอโรบิก" />
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ flex: 1 }}><Field label="กี่นาที" value={min} onChangeText={setMin} keyboardType="number-pad" placeholder="30" /></View>
      <View style={{ flex: 1 }}><DateField label="วันที่" value={d} onChange={setD} max={todayISO()} /></View>
    </View>
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ flex: 1 }}><Btn kind="ghost" label="ยกเลิก" onPress={() => onDone(null)} /></View>
      <View style={{ flex: 1 }}><Btn label="บันทึก" onPress={save} loading={busy} /></View>
    </View>
  </View>;
}
