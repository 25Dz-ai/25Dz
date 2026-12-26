// Isi dengan konfigurasi proyek Firebase milik Anda.
// Firebase Console > Project settings > Your apps > Web app > SDK setup and configuration.
// Nilai ini boleh terlihat publik: keamanan data dijaga oleh firestore.rules, bukan oleh kunci ini.
export const firebaseConfig = {
  apiKey: 'AIzaSyDBFQbyM0PPmrdkrhviX37YYAn0K0gYN2w',
  authDomain: 'dz-4718f.firebaseapp.com',
  projectId: 'dz-4718f',
  appId: '1:1037596723317:web:635ec8bec49d4be3f9103c',
};

export const isConfigured = () => !Object.values(firebaseConfig).some(v => String(v).includes('ISI_'));
