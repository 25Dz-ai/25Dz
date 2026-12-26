// Satu-satunya pintu ke Firebase SDK. Modul lain impor dari sini.
import { initializeApp, deleteApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence, inMemoryPersistence,
  setPersistence, onAuthStateChanged, signInWithEmailAndPassword, signOut, createUserWithEmailAndPassword,
  sendPasswordResetEmail, updatePassword, reauthenticateWithCredential, EmailAuthProvider,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  initializeFirestore, getFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, getDoc, getDocs, getDocFromServer, setDoc, updateDoc, deleteDoc, writeBatch, runTransaction,
  query, where, orderBy, limit, startAfter, onSnapshot, increment, arrayUnion, deleteField, serverTimestamp,
  waitForPendingWrites, Timestamp,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { firebaseConfig } from '../config/firebase-config.js';

export let app, auth, db;

export function initFirebase() {
  app = initializeApp(firebaseConfig);
  // initializeAuth tanpa popup resolver: tidak memuat iframe pihak ketiga.
  auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence] });
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
}

// Instance kedua: dipakai admin membuat akun, dan supervisor memberi otorisasi,
// tanpa mengeluarkan pengguna yang sedang login.
export async function withSecondaryApp(fn) {
  const second = initializeApp(firebaseConfig, `second-${Date.now()}`);
  const auth2 = initializeAuth(second, { persistence: inMemoryPersistence });
  try {
    return await fn({ auth: auth2, db: getFirestore(second) });
  } finally {
    await signOut(auth2).catch(() => {});
    await deleteApp(second).catch(() => {});
  }
}

export {
  indexedDBLocalPersistence, browserSessionPersistence, setPersistence, onAuthStateChanged, signInWithEmailAndPassword,
  signOut, createUserWithEmailAndPassword, sendPasswordResetEmail, updatePassword, reauthenticateWithCredential, EmailAuthProvider,
  collection, doc, getDoc, getDocs, getDocFromServer, setDoc, updateDoc, deleteDoc, writeBatch, runTransaction,
  query, where, orderBy, limit, startAfter, onSnapshot, increment, arrayUnion, deleteField, serverTimestamp, waitForPendingWrites, Timestamp,
};
