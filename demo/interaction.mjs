// The simulation only tracks this fictional destination for the current page.
export function transition(state, action) {
  if (action === 'reset') return { saved:false, fixed:false, result:'ready' };
  if (action === 'toggle') return { ...state, saved:!state.saved, result:state.saved ? 'removed' : 'saved' };
  if (action === 'reload') {
    const saved = state.fixed && state.saved;
    const result = state.saved ? (saved ? 'kept' : 'lost') : (state.result === 'removed' ? 'absent' : 'empty');
    return { ...state, saved, result };
  }
  if (action === 'fix') return { fixed:!state.fixed, saved:false, result:'ready' };
  throw new TypeError('Unknown sample action');
}
export function selectFiles(pack, selected) {
  return { ...pack, files:pack.files.filter(f=>selected.has(f.path)) };
}
