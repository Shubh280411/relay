// Diverse pool of realistic Indian and international names for labeled demo/test participants.

export const INDIAN_DEMO_NAMES: string[] = [
  'Aarav Sharma',
  'Priya Nair',
  'Rohan Verma',
  'Ananya Iyer',
  'Kabir Malhotra',
  'Meera Deshmukh',
  'Arjun Kapoor',
  'Diya Patel',
  'Vikram Rathore',
  'Neha Kulkarni',
  'Siddharth Joshi',
  'Kavya Menon',
  'Aditya Singh',
  'Riya Chatterjee',
  'Karan Mehta',
  'Sneha Reddy',
  'Devansh Gupta',
  'Ishita Banerjee',
  'Manav Khanna',
  'Pooja Agarwal',
  'Nikhil Rao',
  'Tanvi Joshi',
  'Harshvardhan Tiwari',
  'Shruti Mishra',
  'Yash Bhardwaj',
  'Aditi Saxena',
  'Varun Sethi',
  'Nandini Bose',
  'Pranav Thakur',
  'Simran Kaur',
];

export const INTERNATIONAL_DEMO_NAMES: string[] = [
  'Liam Carter',
  'Sofia Martinez',
  'Kenji Takahashi',
  'Amara Okafor',
  'Elena Petrova',
  'Noah Schmidt',
  'Mei Lin',
  'Lucas Silva',
  'Zara Al-Mansoor',
  'Chloe Dubois',
  'Ethan Brooks',
  'Hannah Lindqvist',
  'Mateo Gonzalez',
  'Amina Hassan',
  'Oliver Bennett',
  'Yuki Sato',
  'Isabella Rossi',
  'Daniel Kim',
  'Nadia Benali',
  'Freya Nielsen',
  'Gabriel Costa',
  'Sarah Jenkins',
  'Tomas Novak',
  'Layla Haddad',
  'Jack O’Connor',
  'Grace Adeyemi',
  'Marco Conti',
  'Aisha Rahman',
  'Sebastian Weber',
  'Maya Cohen',
];

export type DemoNameRegion = 'mixed' | 'indian' | 'international';

export function pickDemoNames(
  count: number,
  region: DemoNameRegion,
  existingNames: Set<string>
): string[] {
  const pool =
    region === 'indian'
      ? [...INDIAN_DEMO_NAMES]
      : region === 'international'
        ? [...INTERNATIONAL_DEMO_NAMES]
        : [...INDIAN_DEMO_NAMES, ...INTERNATIONAL_DEMO_NAMES];

  // Fisher-Yates shuffle
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  const chosen: string[] = [];
  for (const name of pool) {
    if (chosen.length >= count) break;
    if (!existingNames.has(name.toLowerCase())) {
      chosen.push(name);
      existingNames.add(name.toLowerCase());
    }
  }

  // If count exceeds unused unique names, recycle with numeric suffix
  let suffix = 2;
  let idx = 0;
  while (chosen.length < count) {
    const base = pool[idx % pool.length];
    const candidate = `${base} ${suffix}`;
    idx += 1;
    if (idx % pool.length === 0) suffix += 1;
    if (!existingNames.has(candidate.toLowerCase())) {
      chosen.push(candidate);
      existingNames.add(candidate.toLowerCase());
    }
  }

  return chosen;
}
