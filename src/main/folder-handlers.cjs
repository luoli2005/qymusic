const channels = require('../shared/channels.cjs');

function registerFolderHandlers(ipc, folders, pickDirectory) {
  // Reconcile scans and edits in order; cancellation can interrupt an in-flight directory read.
  let tail = Promise.resolve();
  let active;
  ipc.handle(channels.musicFolders, (_event, input = {action:'list'}) => {
    if (input?.action === 'cancel') {
      active?.abort();
      return tail.then(() => folders.snapshot());
    }
    const run = async () => {
      if (input.action === 'list') return folders.list();
      const root = typeof input.id === 'string' && folders.row(input.id);
      if (input.action !== 'add' && !root) throw Error('文件夹已移除');
      const controller = new AbortController();
      active = controller;
      try {
        switch (input.action) {
          case 'add':
          case 'exclude': {
            const selected = await pickDirectory(input.action === 'add' ? '添加音乐文件夹' : '选择要排除的子文件夹',root?.path);
            if (!selected || controller.signal.aborted) break;
            if (input.action === 'add') await folders.add(selected,controller.signal);
            else await folders.exclude(root.id,selected,controller.signal);
            break;
          }
          case 'scan': await folders.scan(root.id,controller.signal); break;
          case 'include': await folders.include(root.id,input.relative,controller.signal); break;
          case 'remove': folders.remove(root.id); break;
          default: throw Error('未知的目录操作');
        }
      } finally { active = undefined; }
      return folders.snapshot();
    };
    const result = tail.then(run);
    tail = result.catch(() => {});
    return result;
  });
}
module.exports={registerFolderHandlers};
