import assert from 'node:assert/strict';

export async function checkCollectionViews({click, evaluate, until, nativeTrack, progress, mouse}) {
  const shelf = '.playlist-shelf-overlay';
  const library = '[aria-label="资料库墙"]';
  const queue = 'JSON.parse(window.desktop.loadLibraryState()).queue';
  const playingId = 'navigator.mediaSession.metadata?.title';
  const originalQueue = await evaluate(queue);
  const song = await evaluate(playingId);
  const start = await evaluate(progress);
  await click('歌单架', '.stage-transport');
  await click('舞台横架', shelf);
  await click('查看歌单 夜航电台', shelf);
  await until('four entries in the shelf details', () => evaluate("document.querySelectorAll('.shelf-track').length===4"));
  await click('更多操作 夜航', shelf);
  await until('track menu above shelf', () => evaluate("!!document.querySelector('.shelf-host[inert]') && !!document.querySelector('.modal .menu-actions')"));
  await click('关闭', '.modal');
  await click('关闭歌单架', shelf);
  await until('shelf released the immersive stage', () => evaluate("!document.querySelector('.playlist-shelf-overlay') && !document.querySelector('.stage').inert"));
  await until('stage keeps playing while browsing', () => evaluate(progress+' > '+(start+.25)));
  assert.equal(await evaluate(playingId),song);
  assert.deepEqual(await evaluate(queue),originalQueue);
  await click('返回曲库');
  await click('资料库墙', '.sidebar');
  await click('打开 夜航电台', library);
  await click('查看 夜航', library);
  await until('detail without transport changes', () => evaluate("document.querySelector('[aria-label=曲目详情] h3')?.textContent==='夜航'"));
  assert.equal(await evaluate(playingId),song);
  assert.deepEqual(await evaluate(queue),originalQueue);

  await evaluate(`(() => {
    const input = document.querySelector('input[aria-label=筛选当前墙面]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'天亮以前');
    input.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  await click('播放筛选结果', library);
  await until('filtered scope decodes the matching recording', () => evaluate(nativeTrack('天亮以前')));
  await until('filtered scope contains a single recording', () => evaluate(queue+".join(',')==='demo:before-dawn'"));
  await click('播放队列', '.playerbar');
  await click('队列墙', '.queuepanel');
  const posters = '.playback-wall';
  const selected = "document.querySelector('.playback-wall [role=option][aria-selected=true]')";
  await click('定位当前曲', posters);
  await until('queue wall focused the current recording', () => evaluate(selected+"?.dataset.trackId==='demo:before-dawn'"));
  await click('探索', posters);
  const card = "document.querySelector('.playback-wall [role=option][data-track-id=\"demo:rain-window\"]')";
  await until('demo visible in its original section', () => evaluate('Boolean('+card+')'));
  const point = await until('hit-testable poster in the explore wall', () => evaluate(`(() => {
    const poster = ${card};
    const view = poster.closest('[role=listbox]').getBoundingClientRect();
    const rect = poster.getBoundingClientRect();
    const x = (Math.max(rect.left,view.left) + Math.min(rect.right,view.right))/2;
    const y = (Math.max(rect.top,view.top) + Math.min(rect.bottom,view.bottom))/2;
    return poster.contains(document.elementFromPoint(x,y)) ? {x,y} : null;
  })()`));
  async function press(count) {
    for (const type of ['mousePressed','mouseReleased']) {
      await mouse({type,...point,button:'left',clickCount:count});
    }
  }
  await press(1);
  await until('explore selection is independent of playback', () => evaluate(selected+"?.dataset.trackId==='demo:rain-window'"));
  assert.equal(await evaluate(playingId),'天亮以前');
  assert.deepEqual(await evaluate(queue),['demo:before-dawn']);
  await press(2);
  await until('explore recording decodes', () => evaluate(nativeTrack('雨的侧面')));
  await until('explore restores the four-track section order', () => evaluate(queue+".join(',')==='demo:night-sailing,demo:rain-window,demo:glass-tide,demo:before-dawn'"));
}
