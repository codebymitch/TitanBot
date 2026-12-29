export const TRIVIA_QUESTIONS = Object.freeze([
  // General
  { category: 'General', q: 'What is the hardest naturally occurring mineral on Earth?', options: ['Quartz', 'Diamond', 'Topaz', 'Corundum'], answer: 1 },
  { category: 'General', q: 'Which planet in our solar system has the most moons?', options: ['Jupiter', 'Saturn', 'Uranus', 'Neptune'], answer: 1 },
  { category: 'General', q: 'How many hearts does an octopus have?', options: ['1', '2', '3', '4'], answer: 2 },
  { category: 'General', q: 'Which blood type is known as the universal red-cell donor?', options: ['O-', 'O+', 'AB+', 'A-'], answer: 0 },
  { category: 'General', q: 'What is the only mammal capable of true sustained flight?', options: ['Flying Squirrel', 'Sugar Glider', 'Bat', 'Colugo'], answer: 2 },
  { category: 'General', q: 'Which language has the most native speakers worldwide?', options: ['English', 'Spanish', 'Mandarin Chinese', 'Hindi'], answer: 2 },
  { category: 'General', q: 'What does HTTP stand for?', options: ['HyperText Transfer Protocol', 'High Tech Transmission Path', 'Hyperlink Text Tracking Process', 'Host Transfer Text Protocol'], answer: 0 },
  { category: 'General', q: 'Which instrument has 88 keys on a standard full-size model?', options: ['Harpsichord', 'Accordion', 'Piano', 'Organ'], answer: 2 },

  // Science
  { category: 'Science', q: 'What is the chemical symbol for Gold?', options: ['Gd', 'Go', 'Ag', 'Au'], answer: 3 },
  { category: 'Science', q: 'Which gas makes up roughly 78% of Earth’s atmosphere?', options: ['Oxygen', 'Carbon Dioxide', 'Nitrogen', 'Argon'], answer: 2 },
  { category: 'Science', q: 'What is the powerhouse organelle of a eukaryotic cell?', options: ['Ribosome', 'Mitochondrion', 'Golgi Apparatus', 'Lysosome'], answer: 1 },
  { category: 'Science', q: 'At what temperature are Celsius and Fahrenheit equal?', options: ['-40°', '0°', '-32°', '-273°'], answer: 0 },
  { category: 'Science', q: 'What particle carries a negative electric charge?', options: ['Proton', 'Neutron', 'Electron', 'Photon'], answer: 2 },
  { category: 'Science', q: 'How long does light take to travel from the Sun to Earth?', options: ['About 8 seconds', 'About 8 minutes', 'About 8 hours', 'Instantaneous'], answer: 1 },
  { category: 'Science', q: 'Which element has atomic number 1?', options: ['Helium', 'Lithium', 'Hydrogen', 'Carbon'], answer: 2 },
  { category: 'Science', q: 'What type of bond involves the sharing of electron pairs between atoms?', options: ['Ionic', 'Covalent', 'Metallic', 'Hydrogen'], answer: 1 },

  // Gaming
  { category: 'Gaming', q: 'In Minecraft, what material is required to mine Obsidian?', options: ['Iron Pickaxe', 'Gold Pickaxe', 'Diamond or Netherite Pickaxe', 'Stone Pickaxe'], answer: 2 },
  { category: 'Gaming', q: 'Which company developed the Half-Life and Portal series?', options: ['Valve', 'Bethesda', 'id Software', 'BioWare'], answer: 0 },
  { category: 'Gaming', q: 'What is the name of the fictional city in Grand Theft Auto V?', options: ['Liberty City', 'Vice City', 'Los Santos', 'San Fierro'], answer: 2 },
  { category: 'Gaming', q: 'Which classic 1980 arcade game features Blinky, Pinky, Inky, and Clyde?', options: ['Galaga', 'Donkey Kong', 'Pac-Man', 'Dig Dug'], answer: 2 },
  { category: 'Gaming', q: 'In chess, which piece can only move diagonally?', options: ['Rook', 'Knight', 'Bishop', 'Queen'], answer: 2 },
  { category: 'Gaming', q: 'What is the maximum level a Pokémon can normally reach in the main series?', options: ['50', '99', '100', '120'], answer: 2 },
  { category: 'Gaming', q: 'Which Nintendo franchise stars Link and Princess Zelda?', options: ['Metroid', 'The Legend of Zelda', 'Fire Emblem', 'Xenoblade'], answer: 1 },
  { category: 'Gaming', q: 'In League of Legends, how many players are on each team in Summoner’s Rift?', options: ['3', '4', '5', '6'], answer: 2 },

  // History
  { category: 'History', q: 'In what year did the Apollo 11 mission first land humans on the Moon?', options: ['1965', '1969', '1971', '1973'], answer: 1 },
  { category: 'History', q: 'Who was the first President of the United States?', options: ['Thomas Jefferson', 'John Adams', 'George Washington', 'Benjamin Franklin'], answer: 2 },
  { category: 'History', q: 'Which ancient civilization built Machu Picchu?', options: ['Aztec', 'Maya', 'Inca', 'Olmec'], answer: 2 },
  { category: 'History', q: 'The Berlin Wall fell in which year?', options: ['1985', '1989', '1991', '1993'], answer: 1 },
  { category: 'History', q: 'Who invented the movable-type printing press in Europe around 1440?', options: ['Johannes Gutenberg', 'Leonardo da Vinci', 'Galileo Galilei', 'Isaac Newton'], answer: 0 },
  { category: 'History', q: 'Which ship sank on its maiden voyage in April 1912?', options: ['RMS Lusitania', 'HMHS Britannic', 'RMS Titanic', 'SS Andrea Doria'], answer: 2 },
  { category: 'History', q: 'What ancient writing system used wedge-shaped marks on clay tablets?', options: ['Hieroglyphics', 'Cuneiform', 'Linear B', 'Runes'], answer: 1 },
  { category: 'History', q: 'Which empire was ruled by Augustus as its first emperor?', options: ['Byzantine Empire', 'Roman Empire', 'Ottoman Empire', 'Persian Empire'], answer: 1 },

  // Geography
  { category: 'Geography', q: 'What is the smallest independent country in the world by land area?', options: ['Monaco', 'San Marino', 'Vatican City', 'Liechtenstein'], answer: 2 },
  { category: 'Geography', q: 'Which river flows through Cairo, Egypt?', options: ['Tigris', 'Euphrates', 'Nile', 'Amazon'], answer: 2 },
  { category: 'Geography', q: 'What is the capital city of Japan?', options: ['Kyoto', 'Osaka', 'Tokyo', 'Yokohama'], answer: 2 },
  { category: 'Geography', q: 'Which continent has the most sovereign countries?', options: ['Asia', 'Europe', 'Africa', 'South America'], answer: 2 },
  { category: 'Geography', q: 'Mount Everest lies on the border between Nepal and which region/country?', options: ['India', 'China (Tibet)', 'Bhutan', 'Pakistan'], answer: 1 },
  { category: 'Geography', q: 'Which ocean is the deepest on Earth?', options: ['Atlantic Ocean', 'Indian Ocean', 'Pacific Ocean', 'Southern Ocean'], answer: 2 },
  { category: 'Geography', q: 'What is the capital of Australia?', options: ['Sydney', 'Melbourne', 'Canberra', 'Brisbane'], answer: 2 },
  { category: 'Geography', q: 'Which desert is the largest hot desert in the world?', options: ['Gobi', 'Kalahari', 'Sahara', 'Arabian'], answer: 2 },
]);
