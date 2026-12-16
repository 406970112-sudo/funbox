import { Redirect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Image, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';

import { useAuth } from '@/features/auth/auth-provider';
import { getAPIBaseUrl } from '@/lib/auth-api';
import { AppLoadingScreen } from '@/shared/ui/app-loading-screen';
import { inspect, open, pages, pagesFor, sectionPreview, usesSections, submit, upload, type Api, type Block, type Key, type Operation, type Studio } from '../../../miniprogram/packages/admin/utils/template-studio';

const errors: Record<string, string> = {
  template_invalid: '模板或图片格式无效。封面需为 PNG、JPEG 或 WebP，最大 256 KB。',
  template_conflict: '其他管理员已更新版本。请复制当前修改，再重新加载并合并。',
  mini_admin_forbidden: '没有对应的小程序模板权限，请联系工作台负责人。',
  unauthorized: '登录状态失效，请重新登录。',
};
function createAPI(token: string): Api {
  return async (path, options = {}) => {
    const response = await fetch(getAPIBaseUrl() + '/api/v1/mini-admin' + path, {
      method: options.method || 'GET',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: options.data ? JSON.stringify(options.data) : undefined,
    });
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error(errors[result.error] || '请求失败，请稍后重试。'), { status: response.status });
    return result;
  };
}

function confirmAction(message: string) {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(message));
  return new Promise<boolean>(resolve => Alert.alert('确认操作', message, [
    { text: '取消', onPress: () => resolve(false) }, { text: '确定', onPress: () => resolve(true) },
  ]));
}

function Button({ label, onPress, disabled, primary }: {
  label: string; onPress: () => void; disabled?: boolean; primary?: boolean;
}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({ pressed }) => [s.btn, primary && s.blue, disabled && s.disabled, pressed && s.pressed]}>
    <Text style={[s.btnText, primary && s.white]}>{label}</Text>
  </Pressable>;
}

function Preview({ blocks, image, sections }: { sections: boolean; blocks: Block[]; image: string }) {
  const [tab, setTab] = useState(0);
  const [empty, setEmpty] = useState(false);
  return <View style={s.card}>
    <View style={s.between}><Text style={s.heading}>实时预览</Text>
      {!sections && <Button label={empty ? '查看示例' : '查看空列表'} onPress={() => setEmpty(!empty)} />}</View>
    <View style={s.sample}>
      {image ? <Image style={s.image} source={{ uri: image }} /> : null}
      {blocks.map((b, index) => {
        const id = b.type + index;
        if (sections && b.type !== 'notice') {
          if (b.showBlock === false) return null;
          const preview = sectionPreview(b);
          return <View key={id} style={[s.tile, b.density === 'compact' && s.compact, b.tone === 'accent' && s.accent]}>
            <Text style={s.link}>{preview.label} · {b.type}</Text>
            {preview.texts.map((text, i) => <Text key={i} style={i ? s.body : s.strong}>{text}</Text>)}
            {preview.flags ? <Text style={s.meta}>{preview.flags}</Text> : null}
            {b.onTap ? <Text style={s.meta}>点击 · {b.onTap}</Text> : null}
          </View>;
        }
        switch (b.type) {
          case 'heading': return <View key={id} style={s.between}><Text style={s.title}>{b.title}</Text>
            {!empty && <Text style={s.badge}>1 条新回复</Text>}</View>;
          case 'notice': return <Text key={id} style={s.notice}>{b.text}</Text>;
          case 'pager': return empty ? null : <View key={id} style={s.between}>
            <Text style={s.meta}>上一页</Text><Text style={s.meta}>1 / 2</Text><Text style={s.link}>下一页</Text></View>;
          case 'banner': return <View key={id} style={s.banner}><Text style={s.title}>{b.title}</Text><Text style={s.body}>{b.subtitle}</Text></View>;
          case 'tabs': return <View key={id} style={s.between}>{[b.all, b.hosted, b.joined].map((title, i) =>
            <Pressable key={i} onPress={() => setTab(i)}><Text style={tab === i ? s.link : s.meta}>{title}</Text></Pressable>)}</View>;
          case 'primary': return <Text key={id} style={s.primary}>{b.label}</Text>;
          default: return empty ? <View key={id} style={s.tile}>
            <Text style={s.strong}>{tab === 2 ? b.joinedEmptyTitle : b.emptyTitle}</Text>
            <Text style={s.meta}>{tab === 2 ? b.joinedEmptyText : b.emptyText}</Text>
          </View> : (b.type === 'recordList' ? ['建议增加深色主题', '组局提醒时间设置'] :
            tab === 2 ? ['周日桌游'] : tab === 1 ? ['周六羽毛球'] : ['周六羽毛球', '周日桌游']).map((title, i) =>
            <View key={title} style={[s.tile, b.density === 'compact' && s.compact]}>
              <View style={s.between}><Text style={s.strong}>{title}</Text>
                <Text style={s.link}>{b.type === 'recordList' ? (i ? '处理中' : '已处理') : '还差 1 人'}</Text></View>
              {b.type === 'recordList' ? <Text style={s.meta}>{b.showTime ? '12 月 12 日 10:30　' : ''}{i ? '查看详情' : '新回复'} ›</Text>
                : <Text style={s.meta}>{title === '周日桌游' ? '周日 14:30' : '周六 15:00'}{b.showPlace ? ' · 活动中心' : ''}{b.showMembers ? ' · 3/4 人' : ''}</Text>}
            </View>);
        }
      })}
    </View>
    <Text style={s.meta}>{sections ? '区块预览，业务数据和操作由本地页面提供。' : '使用示例数据，实际样式以微信端为准。'}</Text>
  </View>;
}

export function TemplateScreen() {
  const { status, user, accessToken } = useAuth();
  if (status === 'loading') return <AppLoadingScreen />;
  if (!accessToken || user?.role !== 'admin') return <Redirect href="/profile" />;
  return <Editor key={accessToken} token={accessToken} />;
}

function Editor({ token }: { token: string }) {
  const { width } = useWindowDimensions();
  const [api] = useState(() => createAPI(token));
  const [view, setView] = useState<Studio>();
  const [rights, setRights] = useState({ edit: false, publish: false, owner: false });
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const [json, setJson] = useState(false);
  const generation = useRef(0);
  const wide = width >= 1120 || (width >= 790 && width < 900);
  const run = useCallback(async (work: () => Promise<Studio>, success = '') => {
    const id = ++generation.current;
    setBusy(true);
    setFailure('');
    setMessage('');
    try {
      const next = await work();
      if (id === generation.current) { setView(next); setMessage(success); }
    } catch (err) {
      if (id !== generation.current) return;
      if ([401, 403].includes((err as {status: number}).status)) setView(undefined);
      setFailure(err instanceof Error ? err.message : '网络连接失败');
    } finally {
      if (id === generation.current) setBusy(false);
    }
  }, []);
  const init = useCallback((key: Key) => run(async () => {
    const session = await api('/session') as { owner: boolean; permissions: string[] };
    const edit = session.owner || session.permissions?.includes('templates.edit');
    const publish = session.owner || session.permissions?.includes('templates.publish');
    if (!edit && !publish) throw Object.assign(new Error(errors.mini_admin_forbidden), { status: 403 });
    setRights({ edit, publish, owner: session.owner });
    return open(api, key);
  }), [api, run]);
  useEffect(() => {
    void init(pages[0].key);
    const sequence = generation;
    return () => { sequence.current++; };
  }, [init]);
  const check = view && inspect(view);
  const unsaved = !!(check?.dirty || view?.note);
  useEffect(() => {
    if (!unsaved || Platform.OS !== 'web') return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);
  if (!view || !check) return <View style={s.root}>
    <Text style={failure ? s.error : s.meta}>{failure || '正在读取模板…'}</Text>
    {failure ? <Button label="重新加载" onPress={() => init(pages[0].key)} /> : null}
  </View>;
  const change = (patch: Partial<Studio>) => { setView({ ...view, ...patch }); setMessage(''); };
  const navigate = async (key: Key, revision?: number) => {
    if (unsaved && !await confirmAction('切换后将放弃未保存的改动，继续吗？')) return;
    setJson(false);
    setPicking(false);
    setQuery('');
    if (revision) return run(() => open(api, key, revision, view));
    return init(key);
  };
  const apply = async (op: Operation) => {
    if (op !== 'save' && !await confirmAction(op === 'restore' ? '恢复为新草稿？线上版本保持不变。' :
      '确认已检查差异和服务类目，发布 V' + view.selected.revision + '？用户下次打开页面时生效。')) return;
    return run(async () => {
      await submit(api, view, op);
      return open(api, view.key);
    }, { save: '草稿已保存', restore: '已恢复为新草稿', publish: '已发布' }[op]);
  };
  function chooseCover() {
    return run(async () => {
      const picker = await import('expo-image-picker');
      const result = await picker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.88 });
      if (result.canceled) return view!;
      const raw = result.assets[0].base64;
      if (!raw || raw.length > 349528) throw new Error('请使用 256 KB 以内的 PNG、JPEG 或 WebP。');
      const mime = raw.startsWith('iVBOR') ? 'png' : raw.startsWith('UklGR') ? 'webp' : 'jpeg';
      const patch = await upload(api, view!.key, 'data:image/' + mime + ';base64,' + raw);
      return { ...view!, ...patch };
    });
  }
  const compareId = view.compareId || view.live.revision;
  const page = pages.find(p => p.key === view.key)!;
  const choices = pagesFor(rights).filter(p => (p.group + p.title + p.key).toLowerCase().includes(query.trim().toLowerCase()));
  const groups = [...new Set(choices.map(p => p.group))];
  const editable = rights.edit && !check.old && !busy;
  return <ScrollView contentContainerStyle={s.root}>
    <View style={s.between}>
      <View style={s.line}>
        <Button label={page.group + ' · ' + page.title + (picking ? '  ⌃' : '  ⌄')} primary disabled={busy}
          onPress={() => setPicking(!picking)} />
        <Text style={s.meta}>{page.key}</Text>
      </View>
      <View style={s.line}><Text style={s.badge}>线上 V{view.live.revision} · R{view.releases[0].releaseId}</Text>
        <Button disabled={busy} label="重新加载" onPress={() => navigate(view.key)} /></View>
    </View>
    {picking && <View style={s.card}>
      <TextInput accessibilityLabel="搜索模板" placeholder="按名称、业务分组或页面标识搜索" autoFocus value={query}
        style={s.input} onChangeText={setQuery} autoCapitalize="none" />
      {!groups.length && <Text style={s.meta}>没有找到匹配页面</Text>}
      {groups.map(group => <View key={group} style={s.line}>
        <Text style={s.strong}>{group}</Text>
        {choices.filter(p => p.group === group).map(p => <Button key={p.key} label={p.title}
          primary={page.key === p.key} disabled={busy} onPress={() => navigate(p.key)} />)}
      </View>)}
    </View>}
    {failure ? <Text style={s.error}>{failure}</Text> : null}
    {message ? <Text accessibilityRole="alert" style={s.badge}>{message}</Text> : null}
    <View style={[s.columns, wide && s.horizontal]}>
      <View style={[s.columns, wide && s.grow]}>
        <View style={s.card}>
          <View style={s.between}>
            <Text style={s.heading}>{json ? '编译结果' : '模板源码'} · V{view.selected.revision}{check.dirty ? ' · 未保存' : ''}</Text>
            <Button label={json ? '返回源码' : '查看 JSON'} onPress={() => setJson(!json)} />
          </View>
          <Text style={s.meta}>{check.old ? '历史版本只读，恢复为新草稿后可编辑。' : rights.edit ?
            '可在组件之间插入最多三条 <notice>提示</notice>，密度支持 compact 和 comfortable。' : '仅可复核与发布。'}</Text>
          {page.movable && <Text style={s.meta}>可互换位置的区块有 {page.movable.join('、')}</Text>}
          <TextInput key={String(json)} multiline autoCorrect={false} autoCapitalize="none" spellCheck={false}
            accessibilityLabel={json ? '模板 JSON' : '模板源码'} editable={editable && !json}
            style={s.code} value={json ? JSON.stringify(check.spec, null, 2) || '' : view.source}
            onChangeText={source => change({ source })} maxLength={32768} />
          {check.error ? <Text style={s.error}>{check.error}</Text> : <Text style={s.meta}>协议 {check.contract} · {check.actions.join(' / ')}</Text>}
          {!page.noCover && <View style={s.line}>
            {rights.edit && !check.old ? <Button label={view.cover ? '更换封面' : '添加封面'} disabled={busy} onPress={chooseCover} /> : null}
            {editable && view.cover ? <Button label="移除" onPress={() => change({ cover: '', image: '' })} /> : null}
            <Text selectable style={s.meta}>{view.cover ? 'SHA-256 · ' + view.cover.slice(0, 12) : 'PNG / JPEG / WebP · ≤ 256 KB'}</Text>
          </View>}
        </View>
        {!wide && check.spec ? <Preview key={view.key} sections={usesSections(view.key)} image={view.image} blocks={check.spec.blocks} /> : null}
        <View style={s.card}>
          <View style={s.between}>
            <Text style={s.heading}>与{compareId === view.live.revision ? '线上' : ''} V{compareId} 的差异（{check.changes.length}）</Text>
            {compareId !== view.live.revision && <Button label="返回与线上版本对比" onPress={() => change({ compareId: view.live.revision })} />}
          </View>
          {check.changes.map(d => <View key={d.path} style={s.delta}>
            <Text style={s.meta}>{d.path}</Text><Text selectable style={s.body}>{d.before} → {d.after}</Text>
          </View>)}
          {rights.edit ? <TextInput accessibilityLabel="版本说明" editable={!busy} style={s.input} value={view.note}
            onChangeText={note => change({ note })} placeholder="版本说明（选填）" maxLength={80} /> : null}
          <View style={s.line}>
            {rights.edit && check.old && <Button label="恢复为新草稿" disabled={busy} onPress={() => apply('restore')} />}
            {rights.edit && !check.old && <Button label="保存草稿" disabled={!check.canSave || busy} onPress={() => apply('save')} />}
            {rights.publish && !check.old && <Button label="复核并发布" primary disabled={!check.canPublish || busy} onPress={() => apply('publish')} />}
          </View>
        </View>
      </View>
      <View style={[s.columns, wide && s.side]}>
        {wide && check.spec ? <Preview key={view.key} sections={usesSections(view.key)} image={view.image} blocks={check.spec.blocks} /> : null}
        <View style={s.card}>
          <Text style={s.heading}>版本记录</Text>
          {view.revisions.map(r => {
            const release = view.releases.find(item => item.revision === r.revision);
            return <View key={r.revision} style={[s.version, r.revision === view.selected.revision && s.highlight]}>
              <Pressable accessibilityRole="button" accessibilityLabel={'查看版本 V' + r.revision}
                disabled={busy} onPress={() => navigate(view.key, r.revision)}>
              <View style={s.between}><Text style={s.strong}>V{r.revision} · {r.note || '未填写说明'}</Text>
                <Text style={s.link}>{r.revision === view.live.revision ? '线上' : release ? '已发布' : '草稿'} ›</Text></View>
              <Text style={s.meta}>{r.savedAt ? new Date(r.savedAt).toLocaleString() : '内置'} · {r.author}</Text>
              {release && <Text style={s.meta}>R{release.releaseId} · {release.publishedAt ? new Date(release.publishedAt).toLocaleString() : '内置'} · {release.approvedBy}</Text>}
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={'对比版本 V' + r.revision}
                disabled={busy} onPress={() => change({ compareId: r.revision })}>
                <Text style={s.link}>{compareId === r.revision ? '对比基准' : '与此版对比'}</Text>
              </Pressable>
            </View>;
          })}
        </View>
      </View>
    </View>
  </ScrollView>;
}

const s = StyleSheet.create({
  root: { padding: 18, gap: 16, flexGrow: 1, backgroundColor: '#f3f6fb' },
  columns: { gap: 16, minWidth: 0 }, horizontal: { flexDirection: 'row', alignItems: 'flex-start' },
  grow: { flex: 1 }, side: { width: '40%', maxWidth: 420 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  between: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'space-between' },
  btn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, backgroundColor: '#e5edff' },
  blue: { backgroundColor: '#245add' }, pressed: { opacity: 0.8 }, disabled: { opacity: 0.45 },
  btnText: { color: '#194aa9', fontSize: 14, fontWeight: '600' }, white: { color: '#fff' },
  card: { backgroundColor: '#fff', borderRadius: 16, borderColor: '#e1e8f2', borderWidth: 1, padding: 18, gap: 14 },
  heading: { fontSize: 17, fontWeight: '700', color: '#172b50' },
  body: { color: '#2a4060', fontSize: 14, lineHeight: 22 }, meta: { color: '#5f708b', fontSize: 12, lineHeight: 19 },
  code: { padding: 14, borderRadius: 12, height: 350, backgroundColor: '#122344', color: '#e2efff',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', lineHeight: 22, fontSize: 13, textAlignVertical: 'top' },
  input: { fontSize: 14, borderWidth: 1, borderRadius: 10, padding: 12, borderColor: '#cad7e8', color: '#1f3251' },
  error: { color: '#b61e36', lineHeight: 22 }, link: { color: '#245add', fontWeight: '600', fontSize: 13 },
  badge: { fontSize: 13, fontWeight: '600', color: '#106346', alignSelf: 'center' },
  sample: { backgroundColor: '#f2f6fc', borderRadius: 16, padding: 16, gap: 16 },
  image: { width: '100%', height: 126, borderRadius: 12 },
  title: { fontWeight: '800', color: '#132848', fontSize: 22, flexShrink: 1 },
  strong: { fontWeight: '700', color: '#213752', flexShrink: 1, lineHeight: 21 },
  notice: { padding: 12, fontSize: 14, backgroundColor: '#fff', color: '#2b4a77', borderRadius: 12, lineHeight: 21 },
  accent: { backgroundColor: '#e7efff', borderLeftWidth: 3, borderLeftColor: '#285de2' },
  tile: { backgroundColor: 'white', padding: 16, borderRadius: 12, gap: 12 }, compact: { padding: 10, gap: 6 },
  primary: { borderRadius: 12, backgroundColor: '#245add', textAlign: 'center', padding: 14, color: 'white', fontWeight: '700' },
  banner: { backgroundColor: '#dce8ff', padding: 18, borderRadius: 12, gap: 6 },
  delta: { gap: 4 }, version: { padding: 12, gap: 6, borderRadius: 10 }, highlight: { backgroundColor: '#edf4ff' },
});
