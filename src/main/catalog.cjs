'use strict';

const QQ_DETAIL = 'music.srfDissInfo.DissInfo';
const MAX_BYTES = 16 * 1024 * 1024;

function numericId(id) {
  if (!/^[1-9]\d{0,18}$/.test(String(id)) || !Number.isSafeInteger(Number(id))) {
    throw new Error('平台曲目或歌单编号超出支持范围');
  }
  return Number(id);
}

// These fixed, read-only operations are available only to the bundled account adapters.
// The browser session manages its own authentication and the renderer receives music metadata.
function catalogReads(provider, fetchPage, signal) {
  async function json(url, options = {}) {
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
    const response = await fetchPage(url, { ...options, credentials: 'include', redirect: 'error', signal: timeout });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      const retry = response.headers.get('retry-after');
      const retryAfterMs = retry == null ? undefined : /^\d+$/.test(retry)
        ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
      throw Object.assign(new Error('平台未返回歌单明细'), { status: response.status, retryAfterMs });
    }
    const reader = response.body.getReader();
    const chunks = [];
    let bytes = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > MAX_BYTES) {
          await reader.cancel();
          throw new Error('歌单明细过大');
        }
        chunks.push(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }

  if (provider === 'qq') return {
    async qqPlaylistPage({ id, offset, limit }) {
      if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 200) {
        throw new Error('歌单分页参数无效');
      }
      const param = { disstid: numericId(id), dirid: 0, song_begin: offset, song_num: limit,
        tag: true, userinfo: false, orderlist: true, onlysonglist: false };
      const result = await json('https://u.y.qq.com/cgi-bin/musicu.fcg', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [QQ_DETAIL]: { module: QQ_DETAIL, method: 'CgiGetDiss', param } }),
      });
      const rpc = result?.[QQ_DETAIL];
      if (result?.code !== 0 || rpc?.code !== 0 || !rpc.data || (rpc.data.code ?? 0) !== 0 || (rpc.data.subcode ?? 0) !== 0) {
        throw new Error('QQ 音乐暂未提供这张歌单的明细');
      }
      return rpc.data;
    },
  };

  if (provider === 'netease') {
    let currentUser = null;
    return {
      async neteaseAccount() {
        currentUser = null;
        const data = await json('https://music.163.com/api/nuser/account/get');
        const account = data?.account == null ? data?.account : { id: data.account.id };
        const profile = data?.profile == null ? data?.profile : { userId: data.profile.userId, nickname: data.profile.nickname };
        if (data.code === 200 && profile?.userId && String(account?.id) === String(profile.userId)) {
          currentUser = String(numericId(profile.userId));
        }
        return { code: data.code, account, profile };
      },
      async neteaseUserPlaylists({ uid, offset, limit }) {
        if (String(numericId(uid)) !== currentUser || !Number.isSafeInteger(offset) || offset < 0 ||
            !Number.isInteger(limit) || limit < 1 || limit > 200) throw new Error('当前账号歌单分页无效');
        const params = new URLSearchParams({ uid: currentUser, offset: String(offset), limit: String(limit) });
        const data = await json('https://music.163.com/api/user/playlist?' + params);
        const playlist = Array.isArray(data.playlist) ? data.playlist.map(row => ({
          id: row?.id, name: row?.name, userId: row?.userId, creator: { userId: row?.creator?.userId },
          specialType: row?.specialType, trackCount: row?.trackCount,
        })) : undefined;
        return { code: data.code, more: data.more, uid: data.uid ?? data.userId, playlist };
      },
      neteasePlaylistDetail(id, trackCount) {
        const n = Number.isSafeInteger(trackCount) && trackCount > 0 ? Math.min(trackCount, 1000) : 1000;
        const params = new URLSearchParams({ id: String(numericId(id)), n: String(n) });
        return json('https://music.163.com/api/v6/playlist/detail?' + params);
      },
      neteaseSongDetails(ids) {
        if (!Array.isArray(ids) || !ids.length || ids.length > 200) throw new Error('曲目数量无效');
        const params = new URLSearchParams({ ids: JSON.stringify(ids.map(numericId)) });
        return json('https://music.163.com/api/song/detail?' + params);
      },
    };
  }
  throw new Error('未知音乐平台');
}

module.exports = { catalogReads };
