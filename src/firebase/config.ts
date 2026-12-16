import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, getAuth } from 'firebase/auth'
import { connectDatabaseEmulator, getDatabase } from 'firebase/database'
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions'
import { connectStorageEmulator, getStorage } from 'firebase/storage'

// The emulator build is deliberately a different Vite mode and Firebase project.
// Never route the production project to emulators or vice versa.
const emulatorMode = import.meta.env.MODE === 'emulator'
const firebaseConfig = emulatorMode
  ? {
      apiKey: 'demo-exam-day-resilience',
      authDomain: 'demo-exam-day-resilience.firebaseapp.com',
      databaseURL: 'http://127.0.0.1:9000?ns=demo-exam-day-resilience-default-rtdb',
      projectId: 'demo-exam-day-resilience',
      storageBucket: 'demo-exam-day-resilience.appspot.com',
      messagingSenderId: '000000000000',
      appId: '1:000000000000:web:examdayresilience',
    }
  : {
      apiKey: 'AIzaSyCk2ZCfCeXD_rx8V-662bIcpm70jdUkTQc',
      authDomain: 'champion-2026-fcbd8.firebaseapp.com',
      databaseURL: 'https://champion-2026-fcbd8-default-rtdb.asia-southeast1.firebasedatabase.app',
      projectId: 'champion-2026-fcbd8',
      storageBucket: 'champion-2026-fcbd8.firebasestorage.app',
      messagingSenderId: '608582551010',
      appId: '1:608582551010:web:cb5a629e4c07abb74ea5bb',
    }

export const app = initializeApp(firebaseConfig)
export const auth = getAuth(app)
export const db = getDatabase(app)
export const functions = getFunctions(app)
export const storage = getStorage(app)

if (emulatorMode) {
  // Local-only endpoints; when accessed remotely, tunnel these ports over SSH.
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectDatabaseEmulator(db, '127.0.0.1', 9000)
  connectFunctionsEmulator(functions, '127.0.0.1', 5001)
  connectStorageEmulator(storage, '127.0.0.1', 9199)
}
