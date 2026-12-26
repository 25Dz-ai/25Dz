// Cermin dari firestore.rules untuk tampilan. Keputusan akhir tetap di server.
import { state } from './state.js';

export const isSuper = () => state.profile?.roleId === 'superadmin';

export function can(module, action = 'view') {
  if (!state.profile?.active) return false;
  if (isSuper()) return true;
  return state.role?.permissions?.[module]?.[action] === true;
}

export const allBranches = () => isSuper() || state.role?.allBranches === true;
export const ownOnly = () => !isSuper() && state.role?.ownOnly === true;
export const roleLevel = () => (isSuper() ? 100 : state.role?.level || 0);

export const myBranches = () =>
  state.branches.filter(b => allBranches() || state.profile?.branchIds?.includes(b.id));
