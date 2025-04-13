"use client";

import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { initializeApp } from 'firebase/app';
import { getDatabase, Database } from 'firebase/database';
import { FirebaseApp } from 'firebase/app';

// Firebase configuration
const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  databaseURL: process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

interface FirebaseContextProps {
  app: FirebaseApp | null;
  database: Database | null;
}

const FirebaseContext = createContext<FirebaseContextProps>({
  app: null,
  database: null,
});

interface FirebaseProviderProps {
  children: ReactNode;
}

export const FirebaseProvider: React.FC<FirebaseProviderProps> = ({ children }) => {
  const [app, setApp] = useState<FirebaseApp | null>(null);
  const [database, setDatabase] = useState<Database | null>(null);

  useEffect(() => {
    if (!firebaseConfig.apiKey) {
      console.warn('Firebase API key is missing. Ensure your .env file is correctly configured.');
      return;
    }

    if (!firebaseConfig.databaseURL) {
        console.warn('Firebase database URL is missing. Ensure your .env file is correctly configured.');
        return;
    }

    try {
      const initializedApp = initializeApp(firebaseConfig);
      setApp(initializedApp);
      
      // Ensure the database URL starts with "https://"
      let databaseURL = firebaseConfig.databaseURL;
      if (!databaseURL.startsWith("https://")) {
        databaseURL = "https://" + databaseURL;
      }
      
      setDatabase(getDatabase(initializedApp, databaseURL));
    } catch (error) {
      console.error("Firebase initialization error:", error);
    }
  }, []);

  return (
    <FirebaseContext.Provider value={{ app, database }}>
      {children}
    </FirebaseContext.Provider>
  );
};

export const useDatabase = () => {
  return useContext(FirebaseContext);
};
