/* Word and question lists for the party games. Plain data — add to them freely. */
'use strict';

/* Things that can be drawn. */
const DRAW = `apple banana bicycle bridge butterfly cactus camera candle castle cloud compass crown
dolphin dragon drum elephant envelope feather fireworks flag football giraffe glasses guitar hammer
helicopter igloo island jellyfish kangaroo kettle key kite ladder lighthouse lion lock magnet mountain
mushroom octopus owl paintbrush palm tree parachute penguin piano pineapple pirate pizza rainbow robot
rocket sandwich scarecrow scissors shark snail snowman spider squirrel staircase submarine sunflower
telescope tent tiger toothbrush tornado tractor train treasure umbrella volcano waterfall whale windmill
zebra anchor backpack balloon beehive bell binoculars boot bowl broom bucket cake calendar carrot chair
chimney clock coconut comb crab crocodile cup diamond door ear egg fan fence fork frog ghost gift
grapes hat heart hook horse ice cream jar jeans lamp leaf lemon map moon mouse nest onion peacock
pencil pillow pocket pumpkin ring river sail shoe skateboard sock spoon star swing table teapot
tooth traffic light trophy trumpet turtle vase wallet watch wheel whistle window wizard yo-yo`
  .split(/\n/).join(' ').split(/ (?=[a-z-]+(?: |$))/).reduce((out, w) => {
    // "palm tree", "ice cream" and "traffic light" are two-word entries
    const last = out[out.length - 1];
    if ((last === 'palm' && w === 'tree') || (last === 'ice' && w === 'cream') ||
        (last === 'traffic' && w === 'light')) out[out.length - 1] = last + ' ' + w;
    else out.push(w);
    return out;
  }, []);

/* Single words of five to nine letters, for anagrams and hangman. */
const SPELL = `planet garden bridge rocket silver window orange pencil castle market forest winter
summer island button candle guitar jungle kitten ladder magnet monkey napkin oyster pirate rabbit
saddle ticket tunnel violin wallet zipper anchor basket camera dragon engine falcon gravel harbor
insect jacket kernel lantern machine network octopus package quarter rainbow science teacher umbrella
village whistle blanket captain diamond evening factory gallery holiday journey kitchen library
morning notebook orchard picture railway station thunder uniform vehicle weather airport balcony
chimney dolphin elephant festival giraffe horizon iceberg keyboard mountain painting question
sandwich triangle volcano treasure`.split(/\s+/);

/* [question, correct answer, wrong, wrong, wrong] */
const QUIZ = [
  ['Which planet is known as the Red Planet?', 'Mars', 'Venus', 'Jupiter', 'Mercury'],
  ['How many sides does a hexagon have?', '6', '5', '7', '8'],
  ['What is the largest ocean on Earth?', 'Pacific', 'Atlantic', 'Indian', 'Arctic'],
  ['Which gas do plants take in from the air?', 'Carbon dioxide', 'Oxygen', 'Nitrogen', 'Hydrogen'],
  ['What is the capital of Japan?', 'Tokyo', 'Kyoto', 'Osaka', 'Seoul'],
  ['How many minutes are there in two hours?', '120', '100', '90', '140'],
  ['Which animal is the tallest on land?', 'Giraffe', 'Elephant', 'Camel', 'Ostrich'],
  ['What is the chemical symbol for gold?', 'Au', 'Ag', 'Gd', 'Go'],
  ['Which continent is the Sahara desert in?', 'Africa', 'Asia', 'Australia', 'South America'],
  ['How many players are on the field for one football (soccer) team?', '11', '9', '10', '12'],
  ['What is the hardest natural substance?', 'Diamond', 'Granite', 'Quartz', 'Iron'],
  ['Which instrument has 88 keys?', 'Piano', 'Accordion', 'Organ', 'Harp'],
  ['What is the boiling point of water at sea level, in Celsius?', '100', '90', '110', '212'],
  ['Who wrote "Romeo and Juliet"?', 'William Shakespeare', 'Charles Dickens', 'Jane Austen', 'Mark Twain'],
  ['Which is the smallest prime number?', '2', '1', '3', '0'],
  ['What is the capital of Australia?', 'Canberra', 'Sydney', 'Melbourne', 'Perth'],
  ['How many bones are in the adult human body?', '206', '186', '226', '306'],
  ['Which planet has the most prominent rings?', 'Saturn', 'Jupiter', 'Uranus', 'Neptune'],
  ['What do bees collect from flowers to make honey?', 'Nectar', 'Pollen', 'Sap', 'Dew'],
  ['In which country are the Pyramids of Giza?', 'Egypt', 'Mexico', 'Sudan', 'Peru'],
  ['How many colours are there in a rainbow?', '7', '5', '6', '8'],
  ['What is the largest mammal?', 'Blue whale', 'African elephant', 'Giraffe', 'Hippopotamus'],
  ['Which language has the most native speakers?', 'Mandarin Chinese', 'English', 'Spanish', 'Hindi'],
  ['What is the square root of 144?', '12', '14', '11', '13'],
  ['Which organ pumps blood around the body?', 'Heart', 'Lungs', 'Liver', 'Kidneys'],
  ['What is the longest river in South America?', 'Amazon', 'Orinoco', 'Paraná', 'Magdalena'],
  ['How many strings does a standard guitar have?', '6', '4', '5', '7'],
  ['Which metal is liquid at room temperature?', 'Mercury', 'Lead', 'Tin', 'Zinc'],
  ['What is the capital of Canada?', 'Ottawa', 'Toronto', 'Vancouver', 'Montreal'],
  ['Which shape has three sides?', 'Triangle', 'Square', 'Pentagon', 'Circle'],
  ['What is the freezing point of water in Fahrenheit?', '32', '0', '100', '-32'],
  ['Which is the largest planet in the Solar System?', 'Jupiter', 'Saturn', 'Neptune', 'Earth'],
  ['How many days are there in a leap year?', '366', '365', '364', '367'],
  ['Which bird cannot fly?', 'Penguin', 'Eagle', 'Swallow', 'Pigeon'],
  ['What is the main ingredient of guacamole?', 'Avocado', 'Tomato', 'Cucumber', 'Pea'],
  ['Which country gave the Statue of Liberty to the United States?', 'France', 'United Kingdom', 'Spain', 'Italy'],
  ['How many continents are there?', '7', '5', '6', '8'],
  ['What is the largest country by area?', 'Russia', 'Canada', 'China', 'United States'],
  ['Which blood cells carry oxygen?', 'Red blood cells', 'White blood cells', 'Platelets', 'Plasma cells'],
  ['What is 15 multiplied by 4?', '60', '45', '50', '75'],
  ['Which sea creature has eight arms?', 'Octopus', 'Starfish', 'Crab', 'Jellyfish'],
  ['What is the capital of Italy?', 'Rome', 'Milan', 'Venice', 'Naples'],
  ['Which is the nearest star to Earth?', 'The Sun', 'Sirius', 'Proxima Centauri', 'Polaris'],
  ['How many zeros are in one million?', '6', '5', '7', '9'],
  ['What colour do you get by mixing blue and yellow?', 'Green', 'Purple', 'Orange', 'Brown'],
  ['Which game is played at Wimbledon?', 'Tennis', 'Cricket', 'Golf', 'Rugby'],
  ['What is the tallest mountain above sea level?', 'Mount Everest', 'K2', 'Kilimanjaro', 'Denali'],
  ['Which part of a plant takes in water from the soil?', 'Roots', 'Leaves', 'Stem', 'Flowers'],
  ['How many hours are there in a week?', '168', '148', '178', '144'],
  ['Which vitamin does skin make in sunlight?', 'Vitamin D', 'Vitamin C', 'Vitamin A', 'Vitamin B12'],
  ['What is the capital of Egypt?', 'Cairo', 'Alexandria', 'Luxor', 'Giza'],
  ['Which planet is closest to the Sun?', 'Mercury', 'Venus', 'Earth', 'Mars'],
  ['What is the currency of Japan?', 'Yen', 'Won', 'Yuan', 'Baht'],
  ['How many legs does a spider have?', '8', '6', '10', '12'],
  ['Which country is home to the kangaroo?', 'Australia', 'South Africa', 'Brazil', 'India'],
  ['What is half of 250?', '125', '115', '150', '120'],
  ['Which chess piece moves in an L shape?', 'Knight', 'Bishop', 'Rook', 'King'],
  ['What is frozen water called?', 'Ice', 'Steam', 'Dew', 'Mist'],
  ['Which is the longest bone in the human body?', 'Femur', 'Tibia', 'Humerus', 'Spine'],
  ['How many degrees are in a right angle?', '90', '45', '180', '60']
];

/* Sentences for the typing race: plain ASCII, no doubled spaces. */
const TYPE = [
  'The quick brown fox jumps over the lazy dog near the river bank.',
  'Pack my box with five dozen liquor jugs before the train leaves.',
  'A journey of a thousand miles begins with a single step forward.',
  'Bright stars filled the night sky as the campfire slowly burned out.',
  'Every morning she walked the dog around the lake before work.',
  'The library was quiet except for the sound of turning pages.',
  'Fresh bread from the corner bakery smells best on a cold day.',
  'He fixed the old bicycle with a wrench, some oil and patience.',
  'Our team shipped the new release just before the long weekend.',
  'Two cups of coffee and a clear plan make any Monday easier.',
  'The museum opened a new wing full of ancient maps and globes.',
  'Rain tapped gently on the window while the kettle started to boil.',
  'Please remember to save your work and back it up every evening.',
  'A curious cat climbed the bookshelf and knocked over a vase.',
  'The mountain trail was steep, but the view from the top was worth it.',
  'Good code is read far more often than it is written, so keep it clear.',
  'She solved the puzzle in record time and asked for a harder one.',
  'The orchestra tuned their instruments as the audience took their seats.',
  'Bring a jacket, because the weather by the sea can change quickly.',
  'Small daily habits add up to big changes over the course of a year.',
  'The pilot announced that we would land twenty minutes ahead of time.',
  'Fourteen yellow kites danced above the park on a windy afternoon.',
  'Never trust a spreadsheet that nobody has checked twice.',
  'The garden was full of tomatoes, beans and far too many courgettes.',
  'Quiet focus beats frantic multitasking almost every single time.'
];

/* For odd one out: a category and words that clearly belong to it. */
const ODD = [
  ['Fruit', 'apple banana mango cherry pineapple grape lemon strawberry peach watermelon'],
  ['Animal', 'elephant giraffe penguin kangaroo octopus tiger dolphin owl camel zebra'],
  ['Job', 'doctor pilot teacher chef firefighter plumber farmer dentist artist lawyer'],
  ['Sport', 'tennis football cricket swimming boxing golf basketball skiing cycling rugby'],
  ['Place', 'airport hospital library beach museum stadium supermarket castle desert jungle'],
  ['Kitchen thing', 'kettle toaster spoon fridge oven blender frying-pan teapot whisk colander'],
  ['Instrument', 'guitar piano violin drums trumpet flute harp saxophone cello accordion'],
  ['Vehicle', 'bicycle helicopter submarine tractor scooter ambulance canoe rocket tram motorbike'],
  ['Weather', 'thunder rainbow snow fog hail drizzle hurricane sunshine frost breeze'],
  ['Clothing', 'jacket scarf sandals pyjamas tie raincoat gloves hoodie boots apron'],
  ['Food', 'pizza sushi pancake burger curry noodles taco sandwich omelette lasagne'],
  ['In the office', 'stapler printer whiteboard laptop calendar coffee-mug keyboard deadline meeting badge']
].map(([cat, words]) => ({ cat, words: words.split(/\s+/).map((w) => w.replace(/-/g, ' ')) }));

module.exports = { DRAW, SPELL, QUIZ, TYPE, ODD };
