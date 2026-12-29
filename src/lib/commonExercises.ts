import type { MuscleGroup } from '../types/exercise'

export interface CommonExercise {
  name: string
  primary_muscle_group: MuscleGroup
}

// ~100 exercices les plus courants en salle de musculation, pour demarrer
// vite. En choisir un l'ajoute a la bibliotheque de l'utilisateur.
export const COMMON_EXERCISES: CommonExercise[] = [
  // Pecs
  { name: 'Développé couché barre', primary_muscle_group: 'Pecs' },
  { name: 'Développé couché haltères', primary_muscle_group: 'Pecs' },
  { name: 'Développé incliné barre', primary_muscle_group: 'Pecs' },
  { name: 'Développé incliné haltères', primary_muscle_group: 'Pecs' },
  { name: 'Développé décliné', primary_muscle_group: 'Pecs' },
  { name: 'Écarté couché haltères', primary_muscle_group: 'Pecs' },
  { name: 'Écarté à la poulie (fly)', primary_muscle_group: 'Pecs' },
  { name: 'Dips (pecs)', primary_muscle_group: 'Pecs' },
  { name: 'Développé à la machine', primary_muscle_group: 'Pecs' },
  { name: 'Pompes', primary_muscle_group: 'Pecs' },

  // Dos
  { name: 'Tractions', primary_muscle_group: 'Dos' },
  { name: 'Tractions supination', primary_muscle_group: 'Dos' },
  { name: 'Rowing barre', primary_muscle_group: 'Dos' },
  { name: 'Rowing haltère', primary_muscle_group: 'Dos' },
  { name: 'Tirage horizontal poulie basse', primary_muscle_group: 'Dos' },
  { name: 'Tirage vertical poulie haute', primary_muscle_group: 'Dos' },
  { name: 'Soulevé de terre', primary_muscle_group: 'Dos' },
  { name: 'Rowing T-bar', primary_muscle_group: 'Dos' },
  { name: 'Hyperextensions', primary_muscle_group: 'Dos' },
  { name: 'Shrugs (trapèzes)', primary_muscle_group: 'Dos' },
  { name: 'Pull-over', primary_muscle_group: 'Dos' },
  { name: 'Rowing unilatéral haltères', primary_muscle_group: 'Dos' },

  // Epaules
  { name: 'Développé militaire barre', primary_muscle_group: 'Epaules' },
  { name: 'Développé militaire haltères', primary_muscle_group: 'Epaules' },
  { name: 'Élévations latérales', primary_muscle_group: 'Epaules' },
  { name: 'Élévations frontales', primary_muscle_group: 'Epaules' },
  { name: 'Oiseau (élévations arrière)', primary_muscle_group: 'Epaules' },
  { name: 'Développé Arnold', primary_muscle_group: 'Epaules' },
  { name: 'Face pull', primary_muscle_group: 'Epaules' },
  { name: 'Rowing menton', primary_muscle_group: 'Epaules' },
  { name: 'Développé épaules machine', primary_muscle_group: 'Epaules' },
  { name: 'Élévations latérales poulie', primary_muscle_group: 'Epaules' },

  // Biceps
  { name: 'Curl barre', primary_muscle_group: 'Biceps' },
  { name: 'Curl haltères', primary_muscle_group: 'Biceps' },
  { name: 'Curl marteau', primary_muscle_group: 'Biceps' },
  { name: 'Curl pupitre', primary_muscle_group: 'Biceps' },
  { name: 'Curl à la poulie', primary_muscle_group: 'Biceps' },
  { name: 'Curl concentré', primary_muscle_group: 'Biceps' },
  { name: 'Curl inversé', primary_muscle_group: 'Biceps' },

  // Triceps
  { name: 'Extension triceps poulie haute', primary_muscle_group: 'Triceps' },
  { name: 'Barre au front', primary_muscle_group: 'Triceps' },
  { name: 'Extension nuque haltère', primary_muscle_group: 'Triceps' },
  { name: 'Dips (triceps)', primary_muscle_group: 'Triceps' },
  { name: 'Kickback triceps', primary_muscle_group: 'Triceps' },
  { name: 'Extension triceps corde', primary_muscle_group: 'Triceps' },
  { name: 'Développé serré', primary_muscle_group: 'Triceps' },
  { name: 'Extension triceps unilatérale', primary_muscle_group: 'Triceps' },

  // Avant-bras
  { name: 'Curl poignet', primary_muscle_group: 'Avant-bras' },
  { name: 'Curl poignet inversé', primary_muscle_group: 'Avant-bras' },
  { name: "Farmer's walk", primary_muscle_group: 'Avant-bras' },
  { name: 'Enroulement de barre', primary_muscle_group: 'Avant-bras' },

  // Quadriceps
  { name: 'Squat barre', primary_muscle_group: 'Quadriceps' },
  { name: 'Squat avant', primary_muscle_group: 'Quadriceps' },
  { name: 'Presse à cuisses', primary_muscle_group: 'Quadriceps' },
  { name: 'Fentes', primary_muscle_group: 'Quadriceps' },
  { name: 'Fentes bulgares', primary_muscle_group: 'Quadriceps' },
  { name: 'Leg extension', primary_muscle_group: 'Quadriceps' },
  { name: 'Squat gobelet', primary_muscle_group: 'Quadriceps' },
  { name: 'Hack squat', primary_muscle_group: 'Quadriceps' },
  { name: 'Squat bulgare', primary_muscle_group: 'Quadriceps' },
  { name: 'Step-up', primary_muscle_group: 'Quadriceps' },

  // Ischio-jambiers
  { name: 'Soulevé de terre jambes tendues', primary_muscle_group: 'Ischio-jambiers' },
  { name: 'Leg curl allongé', primary_muscle_group: 'Ischio-jambiers' },
  { name: 'Leg curl assis', primary_muscle_group: 'Ischio-jambiers' },
  { name: 'Good morning', primary_muscle_group: 'Ischio-jambiers' },
  { name: 'Nordic curl', primary_muscle_group: 'Ischio-jambiers' },
  { name: 'Soulevé de terre sumo', primary_muscle_group: 'Ischio-jambiers' },
  { name: 'Glute-ham raise', primary_muscle_group: 'Ischio-jambiers' },

  // Fessiers
  { name: 'Hip thrust', primary_muscle_group: 'Fessiers' },
  { name: 'Fentes marchées', primary_muscle_group: 'Fessiers' },
  { name: 'Kickback fessier poulie', primary_muscle_group: 'Fessiers' },
  { name: 'Abduction hanche machine', primary_muscle_group: 'Fessiers' },
  { name: 'Squat sumo', primary_muscle_group: 'Fessiers' },
  { name: 'Pont fessier', primary_muscle_group: 'Fessiers' },
  { name: 'Step-up fessier', primary_muscle_group: 'Fessiers' },

  // Mollets
  { name: 'Extension mollets debout', primary_muscle_group: 'Mollets' },
  { name: 'Extension mollets assis', primary_muscle_group: 'Mollets' },
  { name: 'Presse mollets', primary_muscle_group: 'Mollets' },
  { name: 'Sauts à la corde', primary_muscle_group: 'Mollets' },

  // Abdos
  { name: 'Crunch', primary_muscle_group: 'Abdos' },
  { name: 'Relevé de jambes suspendu', primary_muscle_group: 'Abdos' },
  { name: 'Planche (gainage)', primary_muscle_group: 'Abdos' },
  { name: 'Russian twist', primary_muscle_group: 'Abdos' },
  { name: 'Crunch poulie haute', primary_muscle_group: 'Abdos' },
  { name: 'Ab wheel', primary_muscle_group: 'Abdos' },
  { name: 'Mountain climber', primary_muscle_group: 'Abdos' },
  { name: 'Gainage latéral', primary_muscle_group: 'Abdos' },
  { name: 'Crunch inversé', primary_muscle_group: 'Abdos' },
  { name: 'Dragon flag', primary_muscle_group: 'Abdos' },

  // Full body
  { name: 'Clean and jerk', primary_muscle_group: 'Full body' },
  { name: 'Snatch', primary_muscle_group: 'Full body' },
  { name: 'Burpees', primary_muscle_group: 'Full body' },
  { name: 'Thruster', primary_muscle_group: 'Full body' },
  { name: 'Kettlebell swing', primary_muscle_group: 'Full body' },
  { name: 'Turkish get-up', primary_muscle_group: 'Full body' },

  // Cardio
  { name: 'Rameur', primary_muscle_group: 'Cardio' },
  { name: 'Vélo elliptique', primary_muscle_group: 'Cardio' },
  { name: 'Course tapis', primary_muscle_group: 'Cardio' },
  { name: 'Assault bike', primary_muscle_group: 'Cardio' },
  { name: 'Corde à sauter', primary_muscle_group: 'Cardio' },
]
