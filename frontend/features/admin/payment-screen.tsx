import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import * as Clipboard from 'expo-clipboard';
import { Redirect, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useAuth } from '@/features/auth/auth-provider';
import { getAPIBaseUrl } from '@/lib/auth-api';
import { paymentAccessIssue, type PaymentAccessIssue } from '@/lib/payment-access';
import { AppLoadingScreen } from '@/shared/ui/app-loading-screen';

type Status = {
  appId: string;
  offerId: string;
  revision: number;
  configured: boolean;
  verifiedAt: number;
  updatedAt: number;
  products: { theme: string; id: string; name: string; active: boolean }[];
};
const callback = 'https://www.xwhub.cn/api/v1/miniprogram/points/pay/notify';
const empty = { appKey: '', token: '', encodingAESKey: '' };
const fields = [
  ['appKey', '现网 AppKey'],
  ['token', 'Token'],
  ['encodingAESKey', 'EncodingAESKey'],
] as const;

function Button({
  label,
  action,
  disabled,
  primary = false,
}: {
  label: string;
  action: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={action}
      style={({ pressed }) => [s.button, primary && s.primary, (disabled || pressed) && s.dim]}
    >
      <Text style={[s.buttonText, primary && s.white]}>{label}</Text>
    </Pressable>
  );
}
function Step({ n, title, done }: { n: number; title: string; done: boolean }) {
  return (
    <View style={s.row}>
      <View style={[s.number, done && s.green]}>
        {done ? (
          <MaterialCommunityIcons name="check" color="#fff" size={17} />
        ) : (
          <Text style={[s.label, s.white]}>{n}</Text>
        )}
      </View>
      <Text style={s.title}>{title}</Text>
    </View>
  );
}

export function PaymentScreen() {
  const { status, accessToken } = useAuth();
  if (status === 'loading') return <AppLoadingScreen />;
  if (!accessToken) return <Redirect href={{ pathname: '/auth', params: { returnTo: '/admin/xpay' } }} />;
  return <Settings key={accessToken} bearer={accessToken} />;
}
function Settings({ bearer }: { bearer: string }) {
  const { user, signOut } = useAuth();
  const { width } = useWindowDimensions();
  const scrollRef = useRef<ScrollView>(null);
  const [data, setData] = useState<Status>();
  const [form, setForm] = useState(empty);
  const [offer, setOffer] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [issue, setIssue] = useState<PaymentAccessIssue | null>(null);
  const [editing, setEditing] = useState(false);
  const [generated, setGenerated] = useState(false);
  const api = useCallback(
    async (method: string, body?: object) => {
      const url = getAPIBaseUrl() + '/api/v1/mini-admin/xpay' + (method === 'POST' ? '/generate' : '');
      if (!/^https:\/\//.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(url))
        throw new Error('支付配置需要安全连接');
      const res = await fetch(url, {
        method,
        headers: { Authorization: 'Bearer ' + bearer, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      }).catch(() => {
        throw new Error('无法连接支付接口，请检查网络、接口地址和跨域配置。');
      });
      const payload = await res.json().catch(() => null);
      const rejection = paymentAccessIssue(res.status, payload, method);
      if (rejection) {
        setData(undefined);
        setForm(empty);
        setGenerated(false);
        setEditing(false);
        setChosen([]);
        setOffer('');
        setIssue(rejection);
        throw new Error(rejection.message);
      }
      if (!res.ok || !payload) {
        const detail = payload?.error === 'xpay_config' && payload.detail;
        throw new Error(typeof detail === 'string' ? detail : '请求失败，请稍后重试');
      }
      return payload;
    },
    [bearer],
  );
  const apply = useCallback((v: Status) => {
    setIssue(null);
    setData(v);
    setForm(empty);
    setGenerated(false);
    setEditing(!v.configured);
    setOffer(v.offerId);
    setChosen(v.products.filter((x) => x.active).map((x) => x.theme));
  }, []);
  const fail = (e: unknown) => {
    setError(e instanceof Error ? e.message : '请求失败');
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };
  useFocusEffect(
    useCallback(() => {
      let active = true;
      setBusy(true);
      setIssue(null);
      setError('');
      setNotice('');
      api('GET')
        .then((v) => {
          if (active) apply(v);
        })
        .catch((e) => {
          if (active) fail(e);
        })
        .finally(() => {
          if (active) setBusy(false);
        });
      return () => {
        active = false;
        setForm(empty);
        setGenerated(false);
      };
    }, [api, apply]),
  );
  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await task();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  function refresh() {
    void run(async () => {
      setIssue(null);
      apply(await api('GET'));
      setNotice('状态已刷新');
    });
  }
  const copy = (value: string, label: string) =>
    void run(async () => {
      if ((await Clipboard.setStringAsync(value)) === false) throw new Error('复制失败，请检查剪贴板权限');
      setNotice(label + ' 已复制');
    });
  if (!data) {
    const checkAccount = issue?.kind === 'permission' || issue?.kind === 'revoked';
    const login = issue?.kind === 'login';
    return (
      <ScrollView style={s.fill} contentContainerStyle={s.scroll}>
        <View style={[s.page, s.access]}>
          <View style={s.card}>
            <Text accessibilityLiveRegion="polite" style={s.title}>
              {issue?.message || error || '正在读取支付配置…'}
            </Text>
            {checkAccount && (
              <>
                {user?.id && (
                  <Text selectable style={s.box}>
                    当前网页账号 ID　{user.id}
                  </Text>
                )}
                <Text style={s.muted}>
                  网页管理员不会自动获得支付权限。请在小程序「我的 → 个人资料与账号」核对账号 ID。
                  如果小程序账号已有权限，可直接在「管理工作台」打开「微信虚拟支付」。
                </Text>
                <Text style={s.muted}>
                  如需使用此网页账号，请小程序负责人在「管理工作台 → 用户管理 → 管理员授权」核对完整账号 ID，保留原权限并仅增选「支付管理」。保存后重新检查权限。
                </Text>
              </>
            )}
            {issue && error && issue.message !== error && <Text style={s.error}>{error}</Text>}
            {!busy && (
              <View style={s.between}>
                {!login && (
                  <Button primary action={refresh} label={checkAccount ? '重新检查权限' : '重新加载'} />
                )}
                {(login || checkAccount) && (
                  <Button
                    primary={login}
                    action={() => void run(signOut)}
                    label={login ? '重新登录' : '退出并切换账号'}
                  />
                )}
              </View>
            )}
          </View>
        </View>
      </ScrollView>
    );
  }
  const active = data.products.filter((p) => p.active).length;
  const pending = data.products.some((p) => chosen.includes(p.theme) !== p.active);
  const verified = !!data.verifiedAt;
  const saleReady = verified && !editing && data.configured;
  const columns = width >= 1160;
  const save = (credentials: boolean) => {
    const count = credentials ? 0 : chosen.length;
    const msg = credentials
      ? (generated ? '请先将推送参数复制到微信表单，保存后无法查看。' : '保存后密钥无法查看。') +
        (active ? '这会暂停所有新收款。' : '保存后收款仍关闭。')
      : count
        ? '确认所选 ' +
          count +
          ' 款道具已在微信线上版本发布，单价均为 ¥0.10？保存后对符合条件的用户立即生效。'
        : '暂停全部新收款？积分兑换和已有订单不受影响。';
    const submit = () =>
      void run(async () => {
        const result = await api('PUT', {
          revision: data.revision,
          offerId: offer,
          ...(credentials ? form : {}),
          enabled: credentials ? [] : chosen,
          confirmPublished: count > 0,
        });
        apply(result);
        scrollRef.current?.scrollTo({ y: 0, animated: false });
        setNotice(
          credentials ? '凭据已保存，请在微信提交消息推送配置。' : count ? '收款范围已更新' : '已暂停新收款',
        );
      });
    if (Platform.OS === 'web') {
      if (window.confirm(msg)) submit();
    } else Alert.alert('确认配置', msg, [{ text: '取消' }, { text: '确认', onPress: submit }]);
  };
  return (
    <ScrollView
      ref={scrollRef}
      style={s.fill}
      contentContainerStyle={s.scroll}
      keyboardShouldPersistTaps="handled"
    >
      <View style={s.page}>
        <View style={s.between}>
          <View style={s.row}>
            <View style={[s.dot, active > 0 && s.green]} />
            <Text style={s.label}>{active ? '已开放 ' + active + ' 款主题收款' : '收款未开放'}</Text>
          </View>
          <Text style={s.muted}>AppID · {data.appId}</Text>
        </View>
        {error || notice ? (
          <Text accessibilityLiveRegion="polite" style={[s.note, error ? s.error : s.info]}>
            {error || notice}
          </Text>
        ) : null}
        <View style={[s.layout, columns && s.columns]}>
          <View style={[s.card, columns && s.left]}>
            <Step n={1} title="支付凭据" done={data.configured} />
            <Text style={s.muted}>微信公众平台 → 虚拟支付 → 基本配置 → 基础配置</Text>
            <Text style={s.label}>OfferID</Text>
            <TextInput
              style={s.input}
              value={offer}
              accessibilityLabel="OfferID"
              onChangeText={setOffer}
              editable={editing && !busy && data.appId !== 'wx1c056466c78d8934'}
              keyboardType="numeric"
            />
            {editing ? (
              <>
                {fields.map(([key, label]) => (
                  <View key={key} style={s.field}>
                    {key === 'token' ? (
                      <View style={s.between}>
                        <Text style={s.label}>推送参数</Text>
                        <Button
                          label="生成一组参数"
                          disabled={busy || !!form.token || !!form.encodingAESKey}
                          action={() =>
                            void run(async () => {
                              const pair = await api('POST');
                              setForm({ ...form, token: pair.token, encodingAESKey: pair.encodingAESKey });
                              setGenerated(true);
                              setNotice('请分别复制到微信表单，先别提交');
                            })
                          }
                        />
                      </View>
                    ) : null}
                    <Text style={s.label}>{label}</Text>
                    <View style={s.row}>
                      <TextInput
                        accessibilityLabel={label}
                        style={[s.input, s.flex]}
                        value={form[key]}
                        onChangeText={(v) => setForm({ ...form, [key]: v })}
                        secureTextEntry
                        autoCorrect={false}
                        autoCapitalize="none"
                        autoComplete="off"
                        editable={!busy}
                        placeholder={
                          data.configured
                            ? '留空保留原值'
                            : key === 'appKey'
                              ? '粘贴现网 AppKey'
                              : '生成或粘贴 ' + label
                        }
                        placeholderTextColor="#8190a4"
                      />
                      {key !== 'appKey' && (
                        <Button
                          action={() => copy(form[key], label)}
                          label="复制"
                          disabled={busy || !form[key]}
                        />
                      )}
                    </View>
                  </View>
                ))}
                <Text style={s.muted}>推送参数请先复制到微信表单。密钥加密保存，提交后无法查看。</Text>
                <View style={s.row}>
                  <Button
                    label="保存凭据"
                    primary
                    disabled={
                      busy ||
                      !offer ||
                      (!data.configured && (!form.appKey || !form.token || !form.encodingAESKey))
                    }
                    action={() => save(true)}
                  />
                  {data.configured && <Button label="取消" disabled={busy} action={() => apply(data)} />}
                </View>
              </>
            ) : (
              <>
                <Text style={s.info}>凭据已加密保存，不显示原值。</Text>
                <Button label="更换凭据" action={() => setEditing(true)} disabled={busy} />
              </>
            )}
          </View>
          <View style={[s.layout, columns && s.right]}>
            <View style={s.card}>
              <Step n={2} title="消息推送" done={verified} />
              <Text style={s.muted}>
                在微信「开发管理 → 消息推送」选择安全模式、XML，填入第 1 步的 Token 和 EncodingAESKey。
              </Text>
              <View style={s.box}>
                <Text selectable style={s.code}>
                  {callback}
                </Text>
              </View>
              <View style={s.row}>
                <Button label="复制回调地址" action={() => copy(callback, '回调地址')} disabled={busy} />
                <Button label="刷新验证状态" action={refresh} disabled={busy || editing || pending} />
              </View>
              <Text style={verified ? s.info : s.muted}>
                {verified
                  ? '已收到签名验证请求 · ' + new Date(data.verifiedAt * 1000).toLocaleString()
                  : '保存凭据后，回微信提交表单，再刷新验证状态。'}
              </Text>
            </View>
            <View style={s.card}>
              <Step n={3} title="节日主题收款" done={!!active} />
              <Text style={s.label}>每款 10 积分或 ¥0.10</Text>
              <Text style={s.muted}>仅勾选微信线上版本已发布的道具。鬼灭之刃仅限 50 积分兑换。</Text>
              {saleReady ? (
                <>
                  <View style={s.between}>
                    <Text style={s.label}>
                      已选 {chosen.length} / {data.products.length}
                    </Text>
                    <Button
                      label={chosen.length ? '清空选择' : '选择全部'}
                      disabled={busy}
                      action={() => setChosen(chosen.length ? [] : data.products.map((p) => p.theme))}
                    />
                  </View>
                  <View style={s.products}>
                    {data.products.map((p) => {
                      const on = chosen.includes(p.theme);
                      return (
                        <Pressable
                          key={p.theme}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: on }}
                          disabled={busy}
                          onPress={() =>
                            setChosen(on ? chosen.filter((id) => id !== p.theme) : [...chosen, p.theme])
                          }
                          style={[s.product, on && s.selected]}
                        >
                          <View style={s.row}>
                            <MaterialCommunityIcons
                              name={on ? 'checkbox-marked' : 'checkbox-blank-outline'}
                              size={19}
                              color={on ? '#2956cd' : '#8491aa'}
                            />
                            <Text style={s.label}>{p.name}</Text>
                          </View>
                          <Text style={s.code}>{p.id}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <Button
                    primary
                    label={chosen.length ? '保存收款范围' : '暂停全部收款'}
                    disabled={busy || !pending}
                    action={() => save(false)}
                  />
                </>
              ) : (
                <Text style={s.box}>
                  {editing && active ? '修改凭据将暂停收款' : '完成凭据保存和地址验证后，可选择 18 款道具。'}
                </Text>
              )}
            </View>
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#f4f6fa' },
  scroll: { padding: 16, paddingBottom: 68 },
  page: { alignSelf: 'center', width: '100%', maxWidth: 1120, gap: 16, paddingVertical: 6 },
  access: { maxWidth: 600 },
  layout: { gap: 16 },
  columns: { flexDirection: 'row', alignItems: 'flex-start' },
  left: { flex: 10 },
  right: { flex: 11, minWidth: 0 },
  card: {
    backgroundColor: 'white',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e1e7f1',
    padding: 20,
    gap: 13,
  },
  between: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  number: {
    backgroundColor: '#355bce',
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
  },
  dot: { width: 9, height: 9, borderRadius: 6, backgroundColor: '#a0abbd' },
  green: { backgroundColor: '#098562' },
  title: { color: '#172648', fontSize: 18, fontWeight: '700' },
  label: { color: '#223457', fontWeight: '600', fontSize: 14 },
  muted: { fontSize: 13, lineHeight: 21, color: '#596b86' },
  field: { gap: 9 },
  flex: { flex: 1, minWidth: 0 },
  input: {
    borderColor: '#d5deeb',
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 12,
    height: 43,
    color: '#162950',
    backgroundColor: '#fbfcff',
    fontSize: 14,
  },
  button: {
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 9,
    backgroundColor: '#edf2ff',
  },
  primary: { backgroundColor: '#3057cf' },
  buttonText: { fontSize: 13, color: '#274ebf', fontWeight: '600' },
  white: { color: '#fff' },
  dim: { opacity: 0.48 },
  box: {
    padding: 12,
    borderRadius: 9,
    backgroundColor: '#f3f6fa',
    color: '#576783',
    lineHeight: 20,
    fontSize: 13,
  },
  note: { padding: 12, borderRadius: 9 },
  error: { backgroundColor: '#ffefed', color: '#b43227' },
  info: { color: '#067755', backgroundColor: '#ebfaf4', padding: 10, borderRadius: 8, fontSize: 13 },
  code: {
    fontFamily: Platform.OS === 'web' ? 'monospace' : undefined,
    fontSize: 12,
    color: '#435475',
    lineHeight: 19,
  },
  products: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  product: {
    flexGrow: 1,
    flexBasis: 154,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#dbe3ef',
    padding: 10,
    gap: 5,
  },
  selected: { backgroundColor: '#f2f6ff', borderColor: '#527be7' },
});
