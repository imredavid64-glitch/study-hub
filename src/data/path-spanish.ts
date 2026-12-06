/**
 * Course: Spanish Basics
 * Units: Greetings & Essentials, Present Tense Verbs, Nouns & Adjectives
 * ~4 lessons, 40+ exercises (Duolingo-style: MCQ, arrange, typed, speak)
 */
import type { Course, Lesson, Exercise, SpeakSpec } from '../features/path/types.js';
import { uid } from '../core/util.js';

function ex(e: any): Exercise {
  return { ...e, id: e.id ?? uid('ex') };
}
function ls(partial: Omit<Lesson, 'id'> & { id?: string }): Lesson {
  return { ...partial, id: partial.id ?? uid('ls') };
}

const speak = (text: string, lang = 'es-ES'): SpeakSpec => ({ text, lang });

// ---- Unit 1: Greetings & Essentials ----
const u1_l1 = ls({
  title: 'Greetings & Goodbyes',
  blurb: 'Hello, goodbye, and polite phrases for any time of day.',
  icon: 'message-circle',
  exercises: [
    ex({ kind: 'mcq', skill: 'greetings', prompt: '¿Cómo se dice "Good morning"?', choices: ['Buenas noches', 'Buenos días', 'Buenas tardes', 'Hola'], answer: 1, explanation: 'Buenos días = Good morning (used until ~12pm).', speak: speak('Buenos días') }),
    ex({ kind: 'mcq', skill: 'greetings', prompt: '"See you later" in Spanish:', choices: ['Hasta luego', 'Hasta mañana', 'Adiós', 'Nos vemos'], answer: 0, explanation: 'Hasta luego = See you later (casual).', speak: speak('Hasta luego') }),
    ex({ kind: 'typed', skill: 'greetings', prompt: 'Write "Good night" in Spanish', answer: 'Buenas noches', explanation: 'Used when going to bed or leaving late at night.', speak: speak('Buenas noches') }),
    ex({ kind: 'arrange', skill: 'greetings', prompt: 'Put the conversation in order:', answer: ['Hola', '¿Cómo estás?', 'Bien, gracias', '¿Y tú?', 'Muy bien'], alternatives: [['Hola', '¿Cómo estás?', 'Bien, gracias', 'Muy bien', '¿Y tú?']], explanation: 'Natural greeting flow.', speak: speak('Hola, ¿cómo estás?') }),
    ex({ kind: 'match', skill: 'greetings', prompt: 'Match Spanish to English:', pairs: [
      { left: 'Hola', right: 'Hello' },
      { left: 'Adiós', right: 'Goodbye' },
      { left: 'Buenos días', right: 'Good morning' },
      { left: 'Buenas tardes', right: 'Good afternoon' },
      { left: 'Buenas noches', right: 'Good night' },
    ]}),
    ex({ kind: 'blank', skill: 'greetings', prompt: 'To say "Nice to meet you", you say: "Mucho ____"', text: 'To say "Nice to meet you", you say: "Mucho ____"', answer: 'gusto', options: ['gusto', 'bien', 'gracias', 'amigo'] }),
  ],
});

const u1_l2 = ls({
  title: 'Introducing Yourself',
  blurb: 'Name, origin, age — the basics of meeting people.',
  icon: 'user',
  exercises: [
    ex({ kind: 'mcq', skill: 'introductions', prompt: '"Me llamo Ana" means:', choices: ['I am Ana', 'My name is Ana', 'I call Ana', 'Ana calls me'], answer: 1, explanation: 'Me llamo = My name is (literally "I call myself").', speak: speak('Me llamo Ana') }),
    ex({ kind: 'typed', skill: 'introductions', prompt: 'How do you say "I am from Mexico"?', answer: 'Soy de México / Soy de Mexico', explanation: 'Soy de = I am from.', speak: speak('Soy de México') }),
    ex({ kind: 'typed', skill: 'introductions', prompt: '"I am 20 years old" (use "tener")', answer: 'Tengo 20 años', explanation: 'In Spanish, you "have" years, not "are" years.', speak: speak('Tengo 20 años') }),
    ex({ kind: 'arrange', skill: 'introductions', prompt: 'Order: "My name is Carlos. I am from Spain. I am 25 years old."', answer: ['Me llamo Carlos', 'Soy de España', 'Tengo 25 años'], explanation: 'Standard introduction order.', speak: speak('Me llamo Carlos. Soy de España. Tengo veinticinco años.') }),
    ex({ kind: 'blank', skill: 'introductions', prompt: 'To ask "Where are you from?", say: "¿De ____ eres?"', text: 'To ask "Where are you from?", say: "¿De ____ eres?"', answer: 'dónde', options: ['dónde', 'quién', 'cómo', 'cuándo'] }),
    ex({ kind: 'mcq', skill: 'introductions', prompt: '"Él ____ profesor" (He is a teacher — permanent trait)', choices: ['está', 'es', 'tiene', 'hace'], answer: 1, explanation: 'Ser for permanent characteristics. Estar for temporary states.', speak: speak('Él es profesor') }),
  ],
});

const u1_l3 = ls({
  title: 'Essential Phrases & Politeness',
  blurb: 'Please, thank you, excuse me, and survival phrases.',
  icon: 'heart-handshake',
  exercises: [
    ex({ kind: 'mcq', skill: 'polite', prompt: '"Please" in Spanish:', choices: ['Gracias', 'Por favor', 'De nada', 'Perdón'], answer: 1, explanation: 'Por favor = Please.', speak: speak('Por favor') }),
    ex({ kind: 'mcq', skill: 'polite', prompt: '"You\'re welcome" (response to gracias):', choices: ['Por favor', 'Perdón', 'De nada', 'Lo siento'], answer: 2, explanation: 'De nada = You\'re welcome (literally "of nothing").', speak: speak('De nada') }),
    ex({ kind: 'typed', skill: 'polite', prompt: 'Write "Excuse me / Sorry" (two common forms)', answer: 'Perdón / Disculpe / Disculpa', explanation: 'Perdón (casual), Disculpe (formal), Disculpa (informal tú).', speak: speak('Perdón') }),
    ex({ kind: 'match', skill: 'polite', prompt: 'Match:', pairs: [
      { left: 'Gracias', right: 'Thank you' },
      { left: 'Por favor', right: 'Please' },
      { left: 'De nada', right: 'You\'re welcome' },
      { left: 'Perdón', right: 'Excuse me / Sorry' },
      { left: 'Lo siento', right: 'I\'m sorry' },
    ]}),
    ex({ kind: 'arrange', skill: 'polite', prompt: 'Order a polite request: "Excuse me, a water, please."', answer: ['Disculpe', 'un agua', 'por favor'], alternatives: [['Perdón', 'un agua', 'por favor']], explanation: 'Get attention, make request, add please.', speak: speak('Disculpe, un agua, por favor') }),
    ex({ kind: 'blank', skill: 'polite', prompt: '"No ____" = "Don\'t mention it" (alternative to de nada)', text: '"No ____" = "Don\'t mention it"', answer: 'hay de qué', options: ['hay de qué', 'importa', 'pasa nada', 'preocupes'] }),
  ],
});

// ---- Unit 2: Present Tense Verbs ----
const u2_l1 = ls({
  title: 'Regular -AR Verbs (Hablar, Comprar, Trabajar)',
  blurb: 'Present tense endings: -o, -as, -a, -amos, -áis, -an.',
  icon: 'volume-2',
  exercises: [
    ex({ kind: 'mcq', skill: 'ar-verbs', prompt: 'Yo ____ (hablar) español.', choices: ['hablo', 'hablas', 'habla', 'hablamos'], answer: 0, explanation: 'Yo form drops -ar, adds -o: hablo.', speak: speak('Hablo español') }),
    ex({ kind: 'mcq', skill: 'ar-verbs', prompt: 'Nosotros ____ (comprar) pan.', choices: ['compro', 'compras', 'compra', 'compramos'], answer: 3, explanation: 'Nosotros form: -amos.', speak: speak('Compramos pan') }),
    ex({ kind: 'typed', skill: 'ar-verbs', prompt: 'Conjugate "trabajar" for "tú"', answer: 'trabajas', explanation: 'Tú form: -as.', speak: speak('Tú trabajas') }),
    ex({ kind: 'arrange', skill: 'ar-verbs', prompt: 'Order the -AR endings for: yo, tú, él, nosotros, vosotros, ellos', answer: ['-o', '-as', '-a', '-amos', '-áis', '-an'], explanation: 'Standard present tense endings.' }),
    ex({ kind: 'blank', skill: 'ar-verbs', prompt: 'Ellos ____ (estudiar) mucho. (They study a lot)', text: 'Ellos ____ (estudiar) mucho.', answer: 'estudian', options: ['estudio', 'estudias', 'estudia', 'estudiamos', 'estudiáis', 'estudian'] }),
    ex({ kind: 'steps', skill: 'ar-verbs', prompt: 'Conjugate "cantar" step by step for all persons', problem: 'Conjugate CANTAR in present tense', steps: [
      { line: 'Infinitive: cantar', hint: 'Remove -ar to get the stem.', why: 'Stem = cant-' },
      { line: 'Stem: cant-', hint: 'Add endings for each person.', why: '-o, -as, -a, -amos, -áis, -an' },
      { line: 'yo canto, tú cantas, él canta', hint: 'Singular forms.', why: 'Add -o, -as, -a' },
      { line: 'nosotros cantamos, vosotros cantáis, ellos cantan', hint: 'Plural forms.', why: 'Add -amos, -áis, -an' },
    ]}),
  ],
});

const u2_l2 = ls({
  title: 'Regular -ER & -IR Verbs (Comer, Vivir, Escribir)',
  blurb: '-ER: -o, -es, -e, -emos, -éis, -en. -IR: -o, -es, -e, -imos, -ís, -en.',
  icon: 'utensils',
  exercises: [
    ex({ kind: 'mcq', skill: 'er-ir-verbs', prompt: 'Yo ____ (comer) manzanas.', choices: ['como', 'comes', 'come', 'comemos'], answer: 0, explanation: 'Yo form of -ER verbs: -o.', speak: speak('Como manzanas') }),
    ex({ kind: 'mcq', skill: 'er-ir-verbs', prompt: 'Ellos ____ (vivir) en Madrid.', choices: ['vivo', 'vives', 'vive', 'viven'], answer: 3, explanation: 'Ellos form of -IR verbs: -en.', speak: speak('Viven en Madrid') }),
    ex({ kind: 'typed', skill: 'er-ir-verbs', prompt: 'Conjugate "escribir" for "nosotros"', answer: 'escribimos', explanation: 'Nosotros form of -IR: -imos.', speak: speak('Nosotros escribimos') }),
    ex({ kind: 'match', skill: 'er-ir-verbs', prompt: 'Match verb to its nosotros form:', pairs: [
      { left: 'comer', right: 'comemos' },
      { left: 'beber', right: 'bebemos' },
      { left: 'vivir', right: 'vivimos' },
      { left: 'escribir', right: 'escribimos' },
      { left: 'abrir', right: 'abrimos' },
    ]}),
    ex({ kind: 'arrange', skill: 'er-ir-verbs', prompt: 'Order -ER endings: yo, tú, él, nosotros, vosotros, ellos', answer: ['-o', '-es', '-e', '-emos', '-éis', '-en'], explanation: 'Note: -ER and -IR share yo, tú, él/ella, ellos; differ in nosotros/vosotros.' }),
    ex({ kind: 'blank', skill: 'er-ir-verbs', prompt: 'Ustedes ____ (leer) el periódico. (You all read the newspaper)', text: 'Ustedes ____ (leer) el periódico.', answer: 'leen', options: ['leo', 'lees', 'lee', 'leemos', 'leéis', 'leen'] }),
  ],
});

const u2_l3 = ls({
  title: 'Key Irregular Verbs: Ser, Estar, Tener, Ir',
  blurb: 'The four most-used verbs — memorize their quirks.',
  icon: 'zap',
  exercises: [
    ex({ kind: 'mcq', skill: 'irregular-verbs', prompt: 'Yo ____ (ser) estudiante.', choices: ['soy', 'estoy', 'tengo', 'voy'], answer: 0, explanation: 'Ser (permanent): yo soy.', speak: speak('Soy estudiante') }),
    ex({ kind: 'mcq', skill: 'irregular-verbs', prompt: 'Yo ____ (estar) cansado.', choices: ['soy', 'estoy', 'tengo', 'voy'], answer: 1, explanation: 'Estar (temporary state): yo estoy.', speak: speak('Estoy cansado') }),
    ex({ kind: 'mcq', skill: 'irregular-verbs', prompt: 'Nosotros ____ (tener) hambre.', choices: ['somos', 'estamos', 'tenemos', 'vamos'], answer: 2, explanation: 'Tener (possession/sensation): nosotros tenemos.', speak: speak('Tenemos hambre') }),
    ex({ kind: 'typed', skill: 'irregular-verbs', prompt: 'Conjugate "ir" (to go) for: yo, tú, él, nosotros, ellos', answer: 'voy, vas, va, vamos, van', explanation: 'Ir is highly irregular: voy, vas, va, vamos, vais, van.', speak: speak('Voy, vas, va, vamos, van') }),
    ex({ kind: 'arrange', skill: 'irregular-verbs', prompt: 'Match each sentence to the correct verb: "I am tall" / "I am tired" / "I have a car" / "I go to school"', answer: ['Soy alto', 'Estoy cansado', 'Tengo un coche', 'Voy a la escuela'], alternatives: [['Estoy cansado', 'Soy alto', 'Tengo un coche', 'Voy a la escuela']], explanation: 'Ser = permanent, Estar = temporary, Tener = possession, Ir = movement.', speak: speak('Soy alto. Estoy cansado. Tengo un coche. Voy a la escuela.') }),
    ex({ kind: 'blank', skill: 'irregular-verbs', prompt: 'Ella ____ (ser) médica. (permanent profession)', text: 'Ella ____ (ser) médica.', answer: 'es', options: ['soy', 'eres', 'es', 'somos', 'sois', 'son'] }),
  ],
});

// ---- Unit 3: Nouns & Adjectives ----
const u3_l1 = ls({
  title: 'Gender & Number of Nouns',
  blurb: 'Masculine/feminine, singular/plural. The -o/-a pattern and exceptions.',
  icon: 'book-open',
  exercises: [
    ex({ kind: 'mcq', skill: 'gender-number', prompt: 'The feminine of "el profesor" is:', choices: ['la profesora', 'el profesora', 'la profesoro', 'el profesor'], answer: 0, explanation: 'Change -or to -ora, el → la.', speak: speak('La profesora') }),
    ex({ kind: 'mcq', skill: 'gender-number', prompt: 'Plural of "el libro":', choices: ['los libros', 'las libros', 'los libro', 'las libro'], answer: 0, explanation: 'Vowel ending: add -s. Article: el → los.', speak: speak('Los libros') }),
    ex({ kind: 'mcq', skill: 'gender-number', prompt: 'Plural of "la ciudad":', choices: ['las ciudad', 'las ciudades', 'los ciudades', 'la ciudades'], answer: 1, explanation: 'Consonant ending: add -es. z → c. Article: la → las.', speak: speak('Las ciudades') }),
    ex({ kind: 'typed', skill: 'gender-number', prompt: 'Make plural: "el examen" (the exam)', answer: 'los exámenes', explanation: 'Consonant ending + accent shift: examen → exámenes.', speak: speak('Los exámenes') }),
    ex({ kind: 'arrange', skill: 'gender-number', prompt: 'Order: singular masculine, singular feminine, plural masculine, plural feminine for "red"', answer: ['rojo', 'roja', 'rojos', 'rojas'], explanation: 'Adjectives match noun in gender and number.', speak: speak('Rojo, roja, rojos, rojas') }),
    ex({ kind: 'blank', skill: 'gender-number', prompt: 'Nouns ending in -ción, -dad, -tad are usually ______.', text: 'Nouns ending in -ción, -dad, -tad are usually ______.', answer: 'feminine', options: ['masculine', 'feminine', 'neutral', 'either'] }),
  ],
});

const u3_l2 = ls({
  title: 'Adjective Agreement & Position',
  blurb: 'Adjectives match the noun. Most go after; some (bueno, malo, grande) go before and shorten.',
  icon: 'type',
  exercises: [
    ex({ kind: 'mcq', skill: 'adj-agreement', prompt: 'Un coche ____ (rojo)', choices: ['roja', 'rojo', 'rojas', 'rojos'], answer: 1, explanation: 'Coche is masculine singular → rojo.', speak: speak('Un coche rojo') }),
    ex({ kind: 'mcq', skill: 'adj-agreement', prompt: 'Unas casas ____ (grande) — remember: grande → gran before noun', choices: ['grande', 'gran', 'grandes', 'grans'], answer: 2, explanation: 'After noun: full form, plural → grandes.', speak: speak('Unas casas grandes') }),
    ex({ kind: 'typed', skill: 'adj-agreement', prompt: 'Write: "A good book" (libro, bueno → buen before masculine noun)', answer: 'Un buen libro', explanation: 'Bueno → buen before masculine singular noun.', speak: speak('Un buen libro') }),
    ex({ kind: 'arrange', skill: 'adj-agreement', prompt: 'Order adjectives correctly: "old red car" (coche, viejo, rojo)', answer: ['coche', 'rojo', 'viejo'], alternatives: [['coche', 'viejo', 'rojo']], explanation: 'Colour usually closest to noun; age/size further out. Both after noun here.', speak: speak('Un coche rojo viejo') }),
    ex({ kind: 'match', skill: 'adj-agreement', prompt: 'Match shortened forms before masculine noun:', pairs: [
      { left: 'bueno', right: 'buen' },
      { left: 'malo', right: 'mal' },
      { left: 'grande', right: 'gran' },
      { left: 'primero', right: 'primer' },
      { left: 'tercero', right: 'tercer' },
    ]}),
  ],
});

const course: Course = {
  id: 'spanish-basics',
  title: 'Spanish Basics',
  subtitle: 'Greetings, present tense, nouns & adjectives',
  icon: 'globe',
  subject: 'Language',
  units: [
    {
      id: 'greetings',
      title: 'Greetings & Essentials',
      blurb: 'Hello, goodbye, introductions, politeness',
      lessons: [u1_l1, u1_l2, u1_l3],
    },
    {
      id: 'present-tense',
      title: 'Present Tense Verbs',
      blurb: 'Regular -AR, -ER, -IR + key irregulars',
      lessons: [u2_l1, u2_l2, u2_l3],
    },
    {
      id: 'nouns-adjectives',
      title: 'Nouns & Adjectives',
      blurb: 'Gender, number, agreement, position',
      lessons: [u3_l1, u3_l2],
    },
  ],
};

export default course;