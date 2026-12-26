// State aplikasi + event bus sederhana.
export const state = {
  user: null, profile: null, role: null, settings: null,
  branches: [], branchId: null, online: navigator.onLine,
};

const bus = new EventTarget();
export const on = (name, fn) => {
  const h = e => fn(e.detail);
  bus.addEventListener(name, h);
  return () => bus.removeEventListener(name, h);
};
export const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));

export const branch = () => state.branches.find(b => b.id === state.branchId) || null;
