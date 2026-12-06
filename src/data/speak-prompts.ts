/**
 * Free-speaking prompts bank for the Speak module.
 * Organized by difficulty tier and language where sensible.
 * At minimum English is covered; other languages can be added.
 */

export type PromptDifficulty = 'beginner' | 'intermediate' | 'advanced';

export interface SpeakingPrompt {
  id: string;
  text: string;
  lang: string; // BCP-47 tag for the prompt language
  difficulty: PromptDifficulty;
  tags?: string[];
  /** Optional follow-up questions for the AI feedback */
  followUp?: string[];
}

/** All prompts, filter by lang and difficulty as needed. */
export const SPEAK_PROMPTS: SpeakingPrompt[] = [
  // English - Beginner
  { id: 'en_b_1', lang: 'en-US', difficulty: 'beginner', text: 'Introduce yourself. What is your name, where are you from, and what do you do?', tags: ['introduction', 'personal'] },
  { id: 'en_b_2', lang: 'en-US', difficulty: 'beginner', text: 'Describe your typical morning routine from the moment you wake up.', tags: ['routine', 'daily-life'] },
  { id: 'en_b_3', lang: 'en-US', difficulty: 'beginner', text: 'Talk about your favorite food and why you like it.', tags: ['food', 'preferences'] },
  { id: 'en_b_4', lang: 'en-US', difficulty: 'beginner', text: 'Describe your home or apartment. How many rooms does it have?', tags: ['home', 'description'] },
  { id: 'en_b_5', lang: 'en-US', difficulty: 'beginner', text: 'What did you do last weekend? Tell me about it.', tags: ['past', 'weekend'] },
  { id: 'en_b_6', lang: 'en-US', difficulty: 'beginner', text: 'Talk about your family. How many people are in your family?', tags: ['family', 'personal'] },
  { id: 'en_b_7', lang: 'en-US', difficulty: 'beginner', text: 'Describe the weather today and how it makes you feel.', tags: ['weather', 'feelings'] },
  { id: 'en_b_8', lang: 'en-US', difficulty: 'beginner', text: 'What are your hobbies? What do you like to do in your free time?', tags: ['hobbies', 'free-time'] },
  { id: 'en_b_9', lang: 'en-US', difficulty: 'beginner', text: 'Describe your best friend. How did you meet?', tags: ['friendship', 'people'] },
  { id: 'en_b_10', lang: 'en-US', difficulty: 'beginner', text: 'Talk about a place you would like to visit and why.', tags: ['travel', 'dreams'] },

  // English - Intermediate
  { id: 'en_i_1', lang: 'en-US', difficulty: 'intermediate', text: 'Describe a challenge you overcame recently. What did you learn from it?', tags: ['challenge', 'growth', 'reflection'] },
  { id: 'en_i_2', lang: 'en-US', difficulty: 'intermediate', text: 'Talk about a book, movie, or show that changed your perspective on something.', tags: ['media', 'opinion', 'critical-thinking'] },
  { id: 'en_i_3', lang: 'en-US', difficulty: 'intermediate', text: 'If you could have dinner with any historical figure, who would it be and why?', tags: ['history', 'hypothetical', 'conversation'] },
  { id: 'en_i_4', lang: 'en-US', difficulty: 'intermediate', text: 'Explain how to do something you are good at (cooking, a sport, a skill) as if teaching a beginner.', tags: ['instruction', 'expertise', 'process'] },
  { id: 'en_i_5', lang: 'en-US', difficulty: 'intermediate', text: 'Describe a memorable trip you took. What made it special?', tags: ['travel', 'memory', 'storytelling'] },
  { id: 'en_i_6', lang: 'en-US', difficulty: 'intermediate', text: 'Talk about a goal you have for this year. What steps will you take to achieve it?', tags: ['goals', 'planning', 'future'] },
  { id: 'en_i_7', lang: 'en-US', difficulty: 'intermediate', text: 'Describe a time when you had to make a difficult decision. How did you decide?', tags: ['decision-making', 'reflection', 'storytelling'] },
  { id: 'en_i_8', lang: 'en-US', difficulty: 'intermediate', text: 'What is your opinion on social media? Has it helped or harmed society?', tags: ['technology', 'opinion', 'society'] },
  { id: 'en_i_9', lang: 'en-US', difficulty: 'intermediate', text: 'Describe a tradition or holiday from your culture that is important to you.', tags: ['culture', 'tradition', 'personal'] },
  { id: 'en_i_10', lang: 'en-US', difficulty: 'intermediate', text: 'Talk about a skill you would like to learn. Why does it interest you?', tags: ['learning', 'aspirations', 'growth'] },

  // English - Advanced
  { id: 'en_a_1', lang: 'en-US', difficulty: 'advanced', text: 'Discuss the impact of artificial intelligence on the future of work. What jobs are at risk and what new opportunities will arise?', tags: ['technology', 'future', 'analysis', 'critical-thinking'] },
  { id: 'en_a_2', lang: 'en-US', difficulty: 'advanced', text: 'Should universities focus more on practical skills or theoretical knowledge? Argue for one side.', tags: ['education', 'debate', 'opinion', 'argumentation'] },
  { id: 'en_a_3', lang: 'en-US', difficulty: 'advanced', text: 'Describe a complex problem in your field of work or study and how you would approach solving it.', tags: ['problem-solving', 'professional', 'analysis'] },
  { id: 'en_a_4', lang: 'en-US', difficulty: 'advanced', text: 'Talk about a time when you changed your mind about something important. What convinced you?', tags: ['critical-thinking', 'growth', 'persuasion'] },
  { id: 'en_a_5', lang: 'en-US', difficulty: 'advanced', text: 'Discuss the role of government in regulating technology companies. Where should the line be drawn?', tags: ['politics', 'technology', 'ethics', 'debate'] },
  { id: 'en_a_6', lang: 'en-US', difficulty: 'advanced', text: 'Explain a concept from your area of expertise to someone outside the field, using analogies.', tags: ['communication', 'teaching', 'expertise', 'simplification'] },
  { id: 'en_a_7', lang: 'en-US', difficulty: 'advanced', text: 'Is it better to be a specialist or a generalist in the modern economy? Defend your position.', tags: ['career', 'strategy', 'debate', 'analysis'] },
  { id: 'en_a_8', lang: 'en-US', difficulty: 'advanced', text: 'Describe an ethical dilemma you have faced (or could face). How would you resolve it?', tags: ['ethics', 'decision-making', 'values'] },
  { id: 'en_a_9', lang: 'en-US', difficulty: 'advanced', text: 'Talk about how your native language shapes the way you think. Give examples.', tags: ['linguistics', 'culture', 'cognition', 'reflection'] },
  { id: 'en_a_10', lang: 'en-US', difficulty: 'advanced', text: 'Discuss the concept of "work-life balance" in the age of remote work. Is it achievable?', tags: ['work', 'society', 'modern-life', 'analysis'] },

  // Spanish - Beginner
  { id: 'es_b_1', lang: 'es-ES', difficulty: 'beginner', text: 'Preséntate. ¿Cómo te llamas, de dónde eres y a qué te dedicas?', tags: ['introducción', 'personal'] },
  { id: 'es_b_2', lang: 'es-ES', difficulty: 'beginner', text: 'Describe tu rutina matutina típica desde que te despiertas.', tags: ['rutina', 'vida-diaria'] },
  { id: 'es_b_3', lang: 'es-ES', difficulty: 'beginner', text: 'Habla de tu comida favorita y por qué te gusta.', tags: ['comida', 'preferencias'] },
  { id: 'es_b_4', lang: 'es-ES', difficulty: 'beginner', text: 'Describe tu casa o apartamento. ¿Cuántas habitaciones tiene?', tags: ['hogar', 'descripción'] },
  { id: 'es_b_5', lang: 'es-ES', difficulty: 'beginner', text: '¿Qué hiciste el fin de semana pasado? Cuéntamelo.', tags: ['pasado', 'fin-de-semana'] },

  // French - Beginner
  { id: 'fr_b_1', lang: 'fr-FR', difficulty: 'beginner', text: 'Présentez-vous. Comment vous appelez-vous, d\'où venez-vous et que faites-vous ?', tags: ['présentation', 'personnel'] },
  { id: 'fr_b_2', lang: 'fr-FR', difficulty: 'beginner', text: 'Décrivez votre routine matinale typique depuis le moment où vous vous réveillez.', tags: ['routine', 'quotidien'] },
  { id: 'fr_b_3', lang: 'fr-FR', difficulty: 'beginner', text: 'Parlez de votre plat préféré et pourquoi vous l\'aimez.', tags: ['nourriture', 'préférences'] },

  // German - Beginner
  { id: 'de_b_1', lang: 'de-DE', difficulty: 'beginner', text: 'Stellen Sie sich vor. Wie heißen Sie, woher kommen Sie und was machen Sie beruflich?', tags: ['vorstellung', 'persönlich'] },
  { id: 'de_b_2', lang: 'de-DE', difficulty: 'beginner', text: 'Beschreiben Sie Ihre typische Morgenroutine vom Aufwachen an.', tags: ['routine', 'alltag'] },
  { id: 'de_b_3', lang: 'de-DE', difficulty: 'beginner', text: 'Sprechen Sie über Ihr Lieblingsessen und warum Sie es mögen.', tags: ['essen', 'vorlieben'] },

  // Japanese - Beginner
  { id: 'ja_b_1', lang: 'ja-JP', difficulty: 'beginner', text: '自己紹介をしてください。お名前、出身、お仕事は何ですか？', tags: ['自己紹介', '個人'] },
  { id: 'ja_b_2', lang: 'ja-JP', difficulty: 'beginner', text: 'あなたの典型的な朝のルーティンについて、起きてから順番に説明してください。', tags: ['ルーティン', '日常生活'] },
  { id: 'ja_b_3', lang: 'ja-JP', difficulty: 'beginner', text: '好きな食べ物と、なぜそれが好きなのか話してください。', tags: ['食べ物', '好み'] },

  // Korean - Beginner
  { id: 'ko_b_1', lang: 'ko-KR', difficulty: 'beginner', text: '자기소개를 해주세요. 이름, 출신, 직업이 무엇인가요?', tags: ['소개', '개인'] },
  { id: 'ko_b_2', lang: 'ko-KR', difficulty: 'beginner', text: '아침에 일어나서부터의 일반적인 아침 루틴을 설명해주세요.', tags: ['루틴', '일상생활'] },
  { id: 'ko_b_3', lang: 'ko-KR', difficulty: 'beginner', text: '가장 좋아하는 음식과 그 이유를 말해주세요.', tags: ['음식', '취향'] },

  // Chinese (Mandarin) - Beginner
  { id: 'zh_b_1', lang: 'zh-CN', difficulty: 'beginner', text: '请做一个自我介绍。你叫什么名字？来自哪里？做什么工作？', tags: ['自我介绍', '个人'] },
  { id: 'zh_b_2', lang: 'zh-CN', difficulty: 'beginner', text: '描述一下你典型的早晨例行公事，从起床开始。', tags: ['日常', '起床'] },
  { id: 'zh_b_3', lang: 'zh-CN', difficulty: 'beginner', text: '说说你最喜欢的食物，以及为什么喜欢它。', tags: ['食物', '喜好'] },

  // Italian - Beginner
  { id: 'it_b_1', lang: 'it-IT', difficulty: 'beginner', text: 'Presentati. Come ti chiami, da dove vieni e cosa fai?', tags: ['presentazione', 'personale'] },
  { id: 'it_b_2', lang: 'it-IT', difficulty: 'beginner', text: 'Descrivi la tua routine mattutina tipica dal momento in cui ti svegli.', tags: ['routine', 'vita-quotidiana'] },
  { id: 'it_b_3', lang: 'it-IT', difficulty: 'beginner', text: 'Parla del tuo cibo preferito e perché ti piace.', tags: ['cibo', 'preferenze'] },

  // Portuguese - Beginner
  { id: 'pt_b_1', lang: 'pt-BR', difficulty: 'beginner', text: 'Apresente-se. Qual é o seu nome, de onde você é e o que você faz?', tags: ['apresentação', 'pessoal'] },
  { id: 'pt_b_2', lang: 'pt-BR', difficulty: 'beginner', text: 'Descreva sua rotina matinal típica desde o momento em que acorda.', tags: ['rotina', 'vida-diária'] },
  { id: 'pt_b_3', lang: 'pt-BR', difficulty: 'beginner', text: 'Fale sobre sua comida favorita e por que você gosta dela.', tags: ['comida', 'preferências'] },
];

/** Get prompts for a specific language and difficulty. */
export function getPrompts(lang: string, difficulty?: PromptDifficulty): SpeakingPrompt[] {
  let filtered = SPEAK_PROMPTS.filter(p => p.lang === lang || p.lang.startsWith(lang.split('-')[0]));
  if (difficulty) filtered = filtered.filter(p => p.difficulty === difficulty);
  return filtered;
}

/** Get a random prompt for a language/difficulty. */
export function getRandomPrompt(lang: string, difficulty?: PromptDifficulty): SpeakingPrompt | undefined {
  const prompts = getPrompts(lang, difficulty);
  if (!prompts.length) return undefined;
  return prompts[Math.floor(Math.random() * prompts.length)];
}

/** Get available languages in the prompt bank. */
export function getPromptLanguages(): string[] {
  return [...new Set(SPEAK_PROMPTS.map(p => p.lang))];
}

/** Get available difficulties for a language. */
export function getPromptDifficulties(lang: string): PromptDifficulty[] {
  const diffs = new Set<PromptDifficulty>();
  getPrompts(lang).forEach(p => diffs.add(p.difficulty));
  return Array.from(diffs);
}