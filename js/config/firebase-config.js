// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyDBFQbyM0PPmrdkrhviX37YYAn0K0gYN2w",
  authDomain: "dz-4718f.firebaseapp.com",
  projectId: "dz-4718f",
  storageBucket: "dz-4718f.firebasestorage.app",
  messagingSenderId: "1037596723317",
  appId: "1:1037596723317:web:635ec8bec49d4be3f9103c",
  measurementId: "G-YT6K0ECF5T"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);