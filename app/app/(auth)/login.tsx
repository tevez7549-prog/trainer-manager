import { OPEN_SIGNUP } from '../../src/lib/flags';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { signInWith, supabase, thError } from '../../src/lib/supabase';
import { Btn, Card, Field, H, Notice, Screen, Txt } from '../../src/ui';
import { C, F, LINE_GREEN, LINE_INK, R } from '../../src/lib/theme';
import { Lockup } from '../../src/ui/Logo';
import { tr, useLang } from '../../src/lib/i18n';

// LINE and Google logos must be their official files; until they are added the buttons carry text only.
function ProviderBtn({ label, bg, fg, border, onPress, busy }: { label: string; bg: string; fg: string; border?: string; onPress: () => void; busy?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ busy: !!busy }} onPress={busy ? undefined : onPress}
      style={(st: any) => ({ minHeight: 52, borderRadius: R.field, backgroundColor: bg, borderWidth: 1, borderColor: border ?? bg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, opacity: busy ? 0.6 : st.pressed ? 0.85 : st.hovered ? 0.93 : 1 })}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={{ fontFamily: F.body, color: fg, fontWeight: '600', fontSize: 16, lineHeight: 24 }}>{tr(label)}</Text>}
    </Pressable>
  );
}

export default function Login() {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState<'' | 'email' | 'google' | 'line'>('');
  const [showEmail, setShowEmail] = useState(!OPEN_SIGNUP);
  // Phone browsers (Safari, Chrome) can be stopped by LINE's own security check; inside the LINE app login always works
  const lineHint = Platform.OS === 'web' && typeof navigator !== 'undefined'
    && /iPhone|iPad|Android/i.test(navigator.userAgent) && !/ Line\//i.test(navigator.userAgent);
  const { lang, setLang } = useLang();

  // Google / LINE send errors back in the address bar
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const q = new URLSearchParams(window.location.search + '&' + window.location.hash.replace(/^#/, ''));
    const d = q.get('error_description') || q.get('error');
    if (d) setErr(thError(d.replace(/\+/g, ' ')));
  }, []);

  async function oauth(p: 'google' | 'line') {
    setErr(''); setBusy(p);
    const { error } = await signInWith(p);
    if (error) { setBusy(''); setErr(thError(error)); }
    // on success the browser leaves this page for Google / LINE
  }

  async function go() {
    setErr('');
    if (!email.trim() || !pw) { setErr('ใส่อีเมลและรหัสผ่าน'); return; }
    setBusy('email');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password: pw });
    setBusy('');
    if (error) setErr(thError(error));
  }

  return (
    <Screen center>
      <View style={{ gap: 16, paddingHorizontal: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}><Lockup height={40} /></View>
          <Pressable accessibilityRole="button" accessibilityLabel="Language" onPress={() => setLang(lang === 'th' ? 'en' : 'th')} hitSlop={8}
            style={{ minHeight: 36, paddingHorizontal: 12, borderRadius: R.pill, borderWidth: 1, borderColor: C.line, justifyContent: 'center' }}>
            <Text style={{ fontFamily: F.body, fontWeight: '600', fontSize: 14, color: C.fg }}>{lang === 'th' ? 'EN' : 'TH'}</Text>
          </Pressable>
        </View>
        <Txt muted size={16}>บันทึกการออกกำลังกาย อาหาร และชวนคนที่คุณรักมาเล่นด้วยกัน</Txt>
      </View>

      <Card>
        <H size={22}>เข้าสู่ระบบ</H>
        <Txt muted size={13.5}>{OPEN_SIGNUP ? 'ครั้งแรกกดแล้วสมัครให้อัตโนมัติ' : 'ใช้อีเมลและรหัสผ่านที่ได้รับจากผู้ดูแล'}</Txt>
        {err ? <Notice text={err} /> : null}
        {OPEN_SIGNUP ? <>
        <ProviderBtn label="ดำเนินการต่อด้วย LINE" bg={LINE_GREEN} fg={LINE_INK} onPress={() => oauth('line')} busy={busy === 'line'} />
        {lineHint ? <Txt muted size={13} style={{ marginTop: -4 }}>ถ้าล็อกอิน LINE ไม่ผ่าน ในหน้า LINE ให้เลือก เข้าสู่ระบบด้วยแอป LINE หรือสแกน QR (ไม่ต้องพิมพ์รหัส LINE) หรือเปิดลิงก์นี้จากในแอป LINE · ใช้ Google หรืออีเมลแทนก็ได้</Txt> : null}
        <ProviderBtn label="ดำเนินการต่อด้วย Google" bg={C.surface} fg={C.fg} border={C.line} onPress={() => oauth('google')} busy={busy === 'google'} />

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 2 }}>
          <View style={{ flex: 1, height: 1, backgroundColor: C.line }} /><Txt muted size={12.5}>หรือ</Txt><View style={{ flex: 1, height: 1, backgroundColor: C.line }} />
        </View>
        </> : null}

        {!showEmail ? (
          <Btn kind="ghost" icon="mail" label="ใช้อีเมลและรหัสผ่าน" onPress={() => setShowEmail(true)} />
        ) : (
          <View style={{ gap: 12 }}>
            <Field label="อีเมล" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" textContentType="username" />
            <Field label="รหัสผ่าน" value={pw} onChangeText={setPw} secureTextEntry autoComplete="current-password" textContentType="password" onSubmitEditing={go} returnKeyType="go" />
            <Btn label="เข้าสู่ระบบ" onPress={go} loading={busy === 'email'} />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Link href="/forgot"><Txt muted size={13.5}>ลืมรหัสผ่าน</Txt></Link>
              {OPEN_SIGNUP ? <Link href="/signup"><Txt size={13.5} style={{ color: C.accent }} bold>สมัครด้วยอีเมล</Txt></Link> : null}
            </View>
          </View>
        )}
      </Card>
      <Txt muted size={12} style={{ textAlign: 'center' }}>
        การเข้าใช้งานถือว่ายอมรับ<Link href="/terms"><Txt size={12} style={{ color: C.accent }}>เงื่อนไขการใช้งาน</Txt></Link>และ<Link href="/privacy"><Txt size={12} style={{ color: C.accent }}>นโยบายความเป็นส่วนตัว</Txt></Link>
      </Txt>
    </Screen>
  );
}
