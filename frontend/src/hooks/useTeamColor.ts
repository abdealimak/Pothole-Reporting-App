import { useState, useEffect } from 'react';
import { auth, db } from '../config/firebase';

export function useTeamColor(defaultColor = '#00FF41') {
  const [teamColor, setTeamColor] = useState(defaultColor);

  useEffect(() => {
    if (!auth().currentUser) return;
    
    // Listen to changes in case they switch factions later
    const unsubscribe = db.collection('users')
      .doc(auth().currentUser!.uid)
      .onSnapshot(doc => {
        if (doc.exists) {
          setTeamColor(doc.data()?.teamColor || defaultColor);
        }
      });
      
    return () => unsubscribe();
  }, [defaultColor]);

  return teamColor;
}
