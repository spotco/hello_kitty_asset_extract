/**
 * Data-driven Quest definitions — representative end-to-end cozy gameplay slices:
 * 1. Forage & deliver Cloudberries -> earn Pearls, Cottage Lamp decoration & Tea Garden outfit
 * 2. Visit Cottage & place a decoration -> earn Pearls, Dreamy Plush & Magical Girl outfit
 * 3. Travel to Starlight Beach & collect Seashells for Hello Kitty -> unlock Crystal Court Fairy + Wings
 * 4. Play Cloud Star Catch with Pompompurin -> earn Pearls & Luck & Lanterns outfit
 */
export const QUESTS = [
  {
    id: 'pekkle_cloudberries',
    title: 'Cloudberry Picnic',
    giverNpcId: 'pekkle',
    summary: 'Gather 3 fresh Cloudberries around Cloudberry Cove and bring them to Pekkle.',
    objectives: [
      {
        id: 'gather_berries',
        type: 'collect',
        itemId: 'cloudberry',
        count: 3,
        consume: true,
        label: 'Collect Cloudberries in Cloudberry Cove',
      },
    ],
    rewards: {
      pearls: 30,
      friendship: 20,
      items: [
        { id: 'cinnamon_roll', count: 1 },
        { id: 'cottage_lamp', count: 1 },
      ],
      outfits: ['teagarden_dressoutfit'],
    },
    dialogue: {
      offerText:
        'Hey Cinnamoroll! I’m putting together a Cloudberry Picnic, and I need 3 fresh Cloudberries from the meadow. Could you help gather them for me?',
      acceptLabel: 'Sure thing! I’ll gather 3 Cloudberries',
      acceptedText:
        'Awesome!! Look for the glowing pink Cloudberries around the trees and paths, then bring them right back!',
      reminderText: 'Still hunting for those 3 glowing Cloudberries around the cove! Check near the pink trees!',
      readyText: 'Ooh, you found 3 fresh Cloudberries!! They look delicious! Ready to share them for the picnic?',
      turnInLabel: '🍓 Hand over 3 Cloudberries',
      completedText:
        'Best picnic ever!! Here are some Pearls, a warm Cinnamon Roll, a Cottage Standing Lamp to decorate with, AND I stitched you the Tea Garden Dress outfit!',
    },
  },
  {
    id: 'mymelody_decorate',
    title: 'Home Sweet Cottage',
    giverNpcId: 'mymelody',
    summary: 'Place any decoration in Cloudberry Cove or inside Cinnamoroll’s Cottage (via Bag -> Place).',
    objectives: [
      {
        id: 'place_deco',
        type: 'flag',
        flag: 'placed_any_decoration',
        label: 'Place a decoration from your Bag',
      },
    ],
    rewards: {
      pearls: 35,
      friendship: 20,
      items: [
        { id: 'dreamy_plush', count: 1 },
        { id: 'cinnamoroll_ottoman', count: 1 },
      ],
      outfits: ['ww_magical'],
    },
    dialogue: {
      offerText:
        'Your cottage and meadow are already so lovely, Cinnamoroll! Try placing one of the decorations from your Bag — like your Cinnamoroll Planter — anywhere you like!',
      acceptLabel: 'Let’s decorate!',
      acceptedText:
        'Open your Bag, choose a decoration, tap Place, and set it down! Come back to show me when you’re done! 🌷',
      reminderText: 'Open your Bag and tap "Place" on your Cinnamoroll Planter or Cafe Sign!',
      readyText: 'Oh!! That decoration looks SO charming! You have a wonderful eye for cozy spaces!',
      turnInLabel: '✨ Show My Melody!',
      completedText:
        'Here’s a fluffy Dreamy Lamb Plush, a Cloud Ottoman, Pearls, and your sparkly Magical Girl outfit! 💖',
    },
  },
  {
    id: 'hellokitty_shells',
    title: 'Starlight Shell Hunt',
    giverNpcId: 'hellokitty',
    summary: 'Collect 3 Sparkling Seashells along Starlight Beach for Hello Kitty.',
    objectives: [
      {
        id: 'gather_shells',
        type: 'collect',
        itemId: 'seashell',
        count: 3,
        consume: true,
        label: 'Collect Sparkling Seashells at Starlight Beach',
      },
    ],
    rewards: {
      pearls: 45,
      friendship: 25,
      items: [{ id: 'cinnamon_roll', count: 2 }],
      outfits: ['ccourt_wings'],
    },
    dialogue: {
      offerText:
        'Cinnamoroll! I’m making shell wind-chimes for Cafe Cinnamon. Could you gather 3 Sparkling Seashells along Starlight Beach for me?',
      acceptLabel: 'I’ll gather 3 Seashells!',
      acceptedText: 'Thank you so much! Look along the sunny shoreline and tidepools!',
      reminderText: 'Look along the sandy shore of Starlight Beach for 3 Sparkling Seashells!',
      readyText: 'Ooh, those shells sparkle so brightly! May I have them for the wind-chimes?',
      turnInLabel: '🐚 Give 3 Sparkling Seashells',
      completedText:
        'These are going to sound magical in the breeze! Please take these Pearls, fresh Cinnamon Rolls, and the Crystal Court Fairy + Wings outfit! 🦋',
    },
  },
  {
    id: 'pompom_starcatch',
    title: 'Cloud Star Catch',
    giverNpcId: 'pompompurin',
    summary: 'Catch at least 5 floating pastel stars in a round of Cloud Star Catch!',
    objectives: [
      {
        id: 'catch_5_stars',
        type: 'activity_score',
        activityId: 'star_catch',
        target: 5,
        label: 'Score 5+ in Cloud Star Catch',
      },
    ],
    rewards: {
      pearls: 40,
      friendship: 20,
      items: [{ id: 'meadow_bench', count: 1 }],
      outfits: ['luckandlantern_lucky'],
    },
    dialogue: {
      offerText:
        'Hey Cinnamoroll~ Floating pastel stars drift down when we start Cloud Star Catch! Think you can fly around and catch 5 in one round?',
      acceptLabel: 'Count me in!',
      acceptedText: 'Talk to me again (or tap the Star button) anytime to start! Flying with Space makes it extra fun!',
      reminderText: 'Try catching 5 floating pastel stars in Cloud Star Catch! Ask me to start a round anytime!',
      readyText: 'Whoaaa, you caught so many floating stars!! That was awesome to watch!',
      turnInLabel: '⭐ Claim Star Catch Prize',
      completedText:
        'You’re a total star flyer! Here’s a Meadow Bench, Pearls, and the Luck & Lanterns Lion outfit! 🦁',
    },
  },
];
