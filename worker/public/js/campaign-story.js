// The messages of a career. Nothing here happens by itself: a message is the answer to something on the road or in the
// standings, and many come back a few races later with what the player's answer led to.
//
// The state keeps only which message, which wording and the names in it; the text is made when it is read. Limits, held
// by the tests: at most 40 words, no exclamation mark, no text twice in a season.

import { clamp, luck, mix, round2, teamName } from "./campaign-people.js";
import { AREAS, push } from "./campaign-teams.js";

const rep = (c, by) => { c.me.rep = round2(clamp(c.me.rep + by, 0, 100)); };
const stand = (c, by) => { c.me.standing = round2(clamp(c.me.standing + by, 0, 100)); };
const mood = (c, id, by) => { if (id) c.mood[id] = round2(clamp((c.mood[id] ?? 0) + by, -1.5, 1.5)); };
const later = (c, races, k, a) => c.later.push({ at: c.abs + races, k, a });
const mine = (c) => c.teams[c.me.team];
const nth = (n) => `P${n}`;

/**
 * from, kind, title, text: the wordings. `d`: the answer that counts when nobody answers. choices: [id, label, what it
 * does]. on: what the message itself changes when it arrives.
 */
export const TEXT = {
  welcome: { from: "Team principal", kind: "team", title: () => "Your seat", text: [
    (a) => `Welcome to ${a.team}. The car is what it is and we are working on it. What we agreed: ${a.goal}. Your desk is next to the coffee machine.`,
    (a) => `Your name is on the door, in tape for now. The agreement at ${a.team}: ${a.goal}. Do that and we talk about better tape.`,
    (a) => `Seat fitted, radio tested, contract filed. ${a.team} asks one thing of you this season: ${a.goal}.`] },
  goalNew: { from: "Team principal", kind: "team", title: () => "What we expect", text: [
    (a) => `New season, new number on the board at ${a.team}: ${a.goal}. I think it fits the car.`,
    (a) => `We looked at the car and at you. For this year ${a.team} writes down: ${a.goal}.`,
    (a) => `The board asked for more, I asked for less. We met here: ${a.goal}.`] },
  half: { from: "Team principal", kind: "team", title: (a) => (a.ok ? "On course" : "Behind the plan"), text: [
    (a) => (a.ok ? `Half the season is gone. ${a.done} of ${a.times} done. Carry on like this and I have nothing to say, which suits us both.` : `Half the season is gone and we count ${a.done} of ${a.times}. There is time. Not a lot of it.`),
    (a) => (a.ok ? `I had to report on you today. ${a.done} of ${a.times} at the halfway mark. It was a short meeting.` : `I had to report on you today. ${a.done} of ${a.times} at the halfway mark. It was a long meeting.`)] },

  win: { from: "Race engineer", kind: "race", title: (a) => `First in ${a.at}`, text: [
    (a) => `The data from ${a.at} is in. For once I have no notes. Somebody left cake on your seat, check before you sit down.`,
    (a) => `We won ${a.at}. The night shift wants the steering wheel for a photo. I said they could have it until Monday.`,
    (a) => `${a.at}: first. The tyres had two laps left in them, the crew had none.`,
    (a) => `I played the last lap of ${a.at} to the people who build the floor. They asked for it again.`] },
  good: { from: "Race engineer", kind: "race", title: (a) => `${nth(a.place)} in ${a.at}`, text: [
    (a) => `${nth(a.place)} with a car for ${nth(a.due)}. I checked ${a.at} twice to be sure it was us.`,
    (a) => `${a.at} was better than our sums. They said ${nth(a.due)}, you said ${nth(a.place)}. We will change the sums.`,
    (a) => `The simulation gave us ${nth(a.due)} in ${a.at}. The simulation was not invited to the debrief.`,
    (a) => `Good stint in ${a.at}. ${nth(a.place)} keeps the lights on here for a while.`] },
  bad: { from: "Race engineer", kind: "race", title: (a) => `${nth(a.place)} in ${a.at}`, text: [
    (a) => `${nth(a.place)} in ${a.at}. The car was worth about ${nth(a.due)}. Come by tomorrow, we go through it corner by corner.`,
    (a) => `I have the traces from ${a.at}. We lose it on the way into the slow corners, all of them. That is fixable.`,
    (a) => `${a.at} did not work. I have written down what was my fault. Bring your half of the list.`,
    (a) => `Not our day in ${a.at}: ${nth(a.place)}. The mechanics have already stopped talking about it, so can we.`] },
  broke: { from: "Chief mechanic", kind: "car", title: (a) => `Out in ${a.at}`, text: [
    (a) => `It was the ${a.why} in ${a.at}. You did nothing wrong. The part is on my table and I am not happy with it.`,
    (a) => `We opened the car. ${a.why}, as we thought in ${a.at}. The next one gets checked by two people.`,
    (a) => `The ${a.why} gave up in ${a.at}. It had been polite about it for three laps, we should have listened.`] },
  drought: { from: "Team principal", kind: "team", title: () => "Three without a flag", text: [
    (a) => `Three races, no finish, last one in ${a.at}. I do not need a fast car next time. I need one that comes back.`,
    (a) => `After ${a.at} the parts store is empty and so is my patience. Bring the next one home.`], on: (c) => stand(c, -3) },

  firstPoint: { from: "Team principal", kind: "moment", title: () => "Your first points", d: "work", text: [
    (a) => `${nth(a.place)} in ${a.at}. First points with us. The crew is standing around the car pretending to work. Go out with them, or keep going?`,
    (a) => `You scored in ${a.at}. ${nth(a.place)}, on paper, signed. The crew has booked a table and left a chair free. Your call.`],
    choices: [["crew", "Eat with the crew", (c, a) => { mine(c).pit += 1.5; later(c, 4, "pointBack", { ...a, crew: 1 }); }], ["work", "Stay with the data", (c, a) => { stand(c, 2); later(c, 4, "pointBack", { ...a, crew: 0 }); }]] },
  pointBack: { from: "Chief mechanic", kind: "moment", title: (a) => (a.crew ? "About that dinner" : "Your notes"), text: [
    (a) => (a.crew ? `Since the evening after ${a.at} two of the crew stay late without being asked. They practise stops. Loudly.` : `The notes you made after ${a.at} went to the factory. Somebody read them. There is a new bracket on the car.`),
    (a) => (a.crew ? `The bill from ${a.at} hangs in the garage, framed. Stops are two tenths quicker since. I draw no conclusions.` : `Remember the evening you stayed in after ${a.at}? The suspension people did too, last week. It helped.`)],
    on: (c, a) => push(mine(c), a.crew ? "pit" : "grip", 1.5) },
  firstPodium: { from: "Press office", kind: "moment", title: () => "Microphones", d: "crew", text: [
    (a) => `${nth(a.place)} in ${a.at}. Eleven microphones are waiting and they all want one sentence. Who gets it?`,
    (a) => `Your first podium, and the press room is full. They will print one line from ${a.at}. Choose which.`],
    choices: [["crew", "Thank the pit crew", (c, a) => { mine(c).pit += 2; later(c, 3, "podiumBack", { ...a, said: "crew" }); }], ["car", "Praise the car", (c, a) => { mine(c).money += 3; later(c, 3, "podiumBack", { ...a, said: "car" }); }],
      ["me", "Talk about next year", (c, a) => { rep(c, 2); stand(c, -4); later(c, 3, "podiumBack", { ...a, said: "me" }); }]] },
  podiumBack: { from: "Press office", kind: "moment", title: () => "What became of it", text: [
    (a) => ({ crew: `The crew cut your line from ${a.at} out of the paper. It is taped inside the wheel gun case.`, car: `The board read what you said in ${a.at}. The wind tunnel has been paid for until winter.`, me: `Your line from ${a.at} is still going round. Two other teams have asked when your contract ends. Ours asked too.` })[a.said],
    (a) => ({ crew: `A school wrote to the wheel crew because of what you said in ${a.at}. They answered every letter.`, car: `The sponsors liked your words in ${a.at} and have sent money instead of flowers.`, me: `People remember you said "next year" in ${a.at}. The team remembers it as well, a little differently.` })[a.said]],
    on: (c, a) => (a.said === "crew" ? push(mine(c), "pit", 1.5) : a.said === "car" ? push(mine(c), "aero", 1.5) : rep(c, 2)) },
  firstWin: { from: "Team principal", kind: "moment", title: () => "The first one", text: [
    (a) => `I was going to write something about ${a.at}. Then the whole factory came down to the yard and stood there. That says it better.`,
    (a) => `They asked me what changed in ${a.at}. I said nothing changed, we were first. It seemed enough.`], on: (c) => { rep(c, 4); stand(c, 4); } },

  again: { from: "Race engineer", kind: "rival", title: (a) => `${a.who}, again`, d: "leave", text: [
    (a) => `That is contact number ${a.n} with ${a.who}, this time in ${a.at}. People have begun to count. Do you want to do something about it?`,
    (a) => `${a.who} and you, ${a.at}, same story as before. The other garage is forty metres away. So are the reporters.`,
    (a) => `I have a folder called ${a.who} now. ${a.at} is in it. How do we handle this?`],
    choices: [["talk", "Walk over and talk", (c, a) => { mood(c, a.id, -0.6); c.heat[a.id] = 0; later(c, 2, "talked", a); }], ["press", "Say it to the press", (c, a) => { rep(c, 1); mood(c, a.id, 0.8); later(c, 2, "pressed", a); }], ["leave", "Leave it on the track", (c, a) => { mood(c, a.id, 0.2); later(c, 3, "unsaid", a); }]] },
  talked: { from: "Race engineer", kind: "rival", title: (a) => `${a.who}, after the talk`, text: [
    (a) => `${a.who} told the drivers' meeting that you came over after ${a.at}. You will get a car's width from now on. Give one back.`,
    (a) => `Somebody left a broken winglet in our garage, signed by ${a.who}. Ours, from ${a.at}. I think that is an apology.`], on: (c, a) => mood(c, a.id, -0.5) },
  pressed: { from: "Race engineer", kind: "rival", title: (a) => `${a.who} has read it`, text: [
    (a) => `${a.who} has your words about ${a.at} taped to the steering wheel. Expect the door to close early.`,
    (a) => `Word from the other garage: ${a.who} did not enjoy the article on ${a.at}. Leave more room than usual, you will not be given any.`], on: (c, a) => mood(c, a.id, 0.5) },
  unsaid: { from: "Race engineer", kind: "rival", title: (a) => `${a.who}, asked about you`, text: [
    (a) => `A reporter asked ${a.who} about ${a.at}. The answer was that you have never said a word about it. It was not clear if that was praise.`,
    (a) => `${a.who} still talks about ${a.at}. You do not. The stewards have noticed the difference.`], on: (c) => rep(c, 1) },
  // The rival of the season (campaign-rival.js)
  rivalNamed: { from: "Press office", kind: "rival", title: (a) => `You and ${a.who}`, d: "quiet", text: [
    (a) => `The papers have put two faces on one page: yours and ${a.who}. ${a.own} points against ${a.pts}. They will count every race from now on. They asked for a sentence.`,
    (a) => `Somebody in the press room has drawn up a list with two columns. One says your name, the other ${a.who}. I have to tell them something by noon.`,
    (a) => `Every question today was about ${a.who}. Where you brake, where ${a.who} brakes. They want it to be a story. What do we give them?`],
    choices: [["praise", "Say something kind", (c, a) => { mood(c, a.id, -0.6); later(c, 2, "rivalSaid", { ...a, kind: 1 }); }], ["needle", "Say you are quicker", (c, a) => { mood(c, a.id, 0.7); rep(c, 1.5); later(c, 2, "rivalSaid", { ...a, kind: 0 }); }], ["quiet", "Say nothing", (c, a) => { stand(c, 1); mood(c, a.id, -0.1); }]] },
  rivalSaid: { from: "Press office", kind: "rival", title: (a) => `${a.who} read it`, text: [
    (a) => (a.kind ? `${a.who} was asked about your kind words and had some ready in return. The page looked almost empty without a quarrel.` : `They read your sentence out to ${a.who}. The answer was a smile, and then the visor went down. I would leave some room.`),
    (a) => (a.kind ? `A note came over from the other garage. No text, only a drawing of two cars side by side. I think ${a.who} means it well.` : `Your sentence hangs in the other garage, printed large. The crew of ${a.who} walks past it every morning.`)] },
  rivalUp: { from: "Race engineer", kind: "rival", title: (a) => `${a.w} to ${a.l}`, text: [
    (a) => `Three in a row ahead of ${a.who}. Their engineer asked me how our brakes are doing. I said warm.`,
    (a) => `${a.who} has looked at the back of your car for three races now. We should keep it clean.`] },
  rivalDown: { from: "Race engineer", kind: "rival", title: (a) => `${a.w} to ${a.l}`, text: [
    (a) => `Three in a row behind ${a.who}. I laid both laps on top of each other. It is not the straights. Come and see me before ${a.next}.`,
    (a) => `${a.who} was ahead again. I have watched it from every camera. There is time in the slow bends, and nobody has to know where we found it.`] },
  rivalLast: { from: "Race engineer", kind: "rival", title: () => "The last one", d: "race", text: [
    (a) => `One race left, and against ${a.who} it says ${a.w} to ${a.l}. Both garages have a list with bets. How do we go into ${a.next}?`,
    (a) => `${a.w} to ${a.l} against ${a.who}, and only ${a.next} to come. The crew wants to know if this is about them too.`],
    choices: [["duel", "This one is for us", (c, a) => { mood(c, a.id, 0.4); c.promises.push({ k: "rival", id: a.id, at: c.abs, who: a.who }); }], ["race", "We drive our race", (c, a) => { mood(c, a.id, -0.3); stand(c, 2); }]] },
  rivalWon: { from: "Chief mechanic", kind: "rival", title: () => "The bets", text: [
    (a) => `You said it was for us, and you stayed ahead of ${a.who}. Somebody has framed the list. The other garage paid in cake.`,
    (a) => `Ahead of ${a.who} when it counted. Nobody here went home before midnight.`], on: (c) => { mine(c).pit += 3; stand(c, 5); } },
  rivalLost: { from: "Chief mechanic", kind: "rival", title: () => "The bets", text: [
    (a) => `${a.who} was ahead. We baked the cake ourselves and carried it over. They cut it into two halves and sent one back.`,
    (a) => `The bet went to the garage of ${a.who}. They took the money and left us the list. It hangs in the workshop, for next year.`], on: (c) => { stand(c, -1); } },
  rivalEnd: { from: "Press office", kind: "rival", title: (a) => `${a.w} to ${a.l}, the end`, text: [
    (a) => (a.w > a.l ? `The last page of the season shows you ahead of ${a.who}, ${a.w} to ${a.l}. They asked for a picture of you both. You are allowed to smile.` : a.w < a.l ? `The last page of the season goes to ${a.who}, ${a.l} to ${a.w}. They kept a small corner for you and called it unfinished.` : `${a.w} each. The paper printed the page with an empty line under your names and that of ${a.who}. To be continued, it says.`),
    (a) => (a.w > a.l ? `${a.w} to ${a.l}. A parcel came from ${a.who}: a brake disc, worn to the limit, signed. I think that is a compliment.` : a.w < a.l ? `${a.l} to ${a.w} for ${a.who}. A parcel came: a brake disc, hardly worn, signed. I think that is a joke.` : `${a.w} to ${a.l} against ${a.who}. Both garages claim they won. Nobody wants to count again.`)] },
  rivalHome: { from: "Press office", kind: "rival", title: (a) => `${a.who} moves in`, text: [
    (a) => `All last season you were counted against ${a.who}. From today you share a garage. The seats are four metres apart. I measured it, somebody is going to ask.`,
    (a) => `${a.who} has the locker next to yours now. Last year it was ${a.w} to ${a.l}. The crew has taken the list off the wall, for the peace.`] },
  hospital: { from: "Team doctor", kind: "rival", title: (a) => `${a.who} is in hospital`, d: "note", text: [
    (a) => `${a.who} will miss ${a.n === 1 ? "a race" : `${a.n} races`} after ${a.at}. You two touched, so people will look at what you do now. Visiting hours end at eight.`,
    (a) => `Nothing that will not heal, they say, but ${a.who} is out for ${a.n === 1 ? "one race" : `${a.n} races`}. You were part of it in ${a.at}. Will you go?`],
    choices: [["visit", "Go there", (c, a) => { mood(c, a.id, -1); later(c, a.n + 1, "healed", { ...a, went: 1 }); }], ["note", "Send a message", (c, a) => { mood(c, a.id, -0.2); stand(c, 1); later(c, a.n + 1, "healed", { ...a, went: 0 }); }]] },
  healed: { from: "Race engineer", kind: "rival", title: (a) => `${a.who} is back`, text: [
    (a) => (a.went ? `${a.who} drives again and asked me to give you this: a hospital spoon. I did not ask.` : `${a.who} drives again. Your message was read, I am told. Nothing more was said about it.`),
    (a) => (a.went ? `${a.who} is back in the car and mentioned your visit on television. Short, but it was there.` : `${a.who} is back in the car, and walked past our garage without looking in.`)], on: (c, a) => (a.went ? rep(c, 2) : mood(c, a.id, 0.3)) },

  order: { from: "Team principal", kind: "team", title: () => "One car first", d: "no", text: [
    (a) => `${a.who} has ${a.gap} points more than you and we need every one. If you two meet in ${a.next}, do not fight. Will you do it?`,
    (a) => `I do not like writing this. In ${a.next}, ${a.who} goes first if you are close together. I would like your word.`],
    choices: [["yes", "Give my word", (c, a) => { stand(c, 2); c.promises.push({ k: "order", id: a.id, at: c.abs, who: a.who }); }], ["no", "Refuse", (c, a) => { stand(c, -7); rep(c, 1); mood(c, a.id, 0.5); later(c, 3, "orderNo", a); }]] },
  orderKept: { from: "Team principal", kind: "team", title: () => "Thank you", text: [
    (a) => `You kept your word in ${a.at}. ${a.who} noticed. I have written it down where I write such things down.`,
    (a) => `${a.at} went as agreed. ${a.who} owes you one, and I owe you two.`], on: (c, a) => { stand(c, 5); rep(c, 1); mood(c, a.id, -0.5); later(c, 3, "orderPaid", a); } },
  orderPaid: { from: "Chief mechanic", kind: "team", title: () => "New parts", text: [
    (a) => `One new floor arrived, not two. It goes on your car. The boss said you would know why.`,
    (a) => `${a.who} asked for the new wing. You get it. Something about ${a.at}.`], on: (c) => { c.me.parts = 1; } },
  orderBroken: { from: "Team principal", kind: "team", title: () => "We had an agreement", text: [
    (a) => `You finished in front of ${a.who} in ${a.at}. We both know what we said before. I will not ask you again soon.`,
    (a) => `In ${a.at} your word lasted until the first straight. ${a.who} has said nothing to me, which is worse.`], on: (c, a) => { stand(c, -9); rep(c, -4); mood(c, a.id, 0.8); } },
  orderNo: { from: "Team principal", kind: "team", title: () => "Since you refused", text: [
    (a) => `I told the board you would not move over for ${a.who}. One of them laughed, the one who signs the parts orders. Good news, then.`,
    (a) => `${a.who} has stopped sharing setups since you said no. I can live with it. Can you?`], on: (c, a) => mood(c, a.id, 0.2) },
  helper: { from: "Team principal", kind: "team", title: () => "You go first", d: "race", text: [
    (a) => `You are ${a.gap} points ahead of ${a.who}. I can ask for room in ${a.next}. Do you want that?`,
    (a) => `The sums say you are our better chance this year. ${a.who} would move over if I asked. Should I?`],
    choices: [["ask", "Ask for it", (c, a) => { mood(c, a.id, 0.7); c.me.parts = 1; later(c, 3, "helperBack", { ...a, asked: 1 }); }], ["race", "We race", (c, a) => { rep(c, 1); mood(c, a.id, -0.6); later(c, 3, "helperBack", { ...a, asked: 0 }); }]] },
  helperBack: { from: "Race engineer", kind: "team", title: (a) => `About ${a.who}`, text: [
    (a) => (a.asked ? `${a.who} moves over when asked, and counts how often. I saw the list. It has dates.` : `${a.who} told the engineers that you turned down the help. We get both sets of data now, unasked.`),
    (a) => (a.asked ? `The garage has a line down the middle since you became first driver. Tape, but still.` : `${a.who} brought the setup sheet over this morning. First time this year.`)], on: (c, a) => (a.asked ? stand(c, -2) : push(mine(c), "grip", 1.5)) },
  mateThree: { from: "Race engineer", kind: "team", title: () => "Three in a row", d: "own", text: [
    (a) => `${a.who} has been ahead of you three times running, ${a.at} the last. Same car, so the answer is in the data. Shall I ask for it?`,
    (a) => `Three times now ${a.who} came home first of our two. I can lay the traces over each other. It will not be pleasant.`],
    choices: [["ask", "Ask for the data", (c, a) => { mood(c, a.id, -0.3); stand(c, -1); push(mine(c), "grip", 1); later(c, 3, "mateBack", { ...a, asked: 1 }); }], ["own", "Find it myself", (c, a) => { stand(c, 1); later(c, 3, "mateBack", { ...a, asked: 0 }); }]] },
  mateBack: { from: "Race engineer", kind: "team", title: (a) => `You and ${a.who}`, text: [
    (a) => (a.ahead ? `Since we spoke you have beaten ${a.who} again. I will keep the sheet with the traces, as a souvenir.` : `I still have that sheet with your lap and the one of ${a.who}. The gap is smaller. It is still a gap.`),
    (a) => (a.ahead ? `${a.who} asked to see your data this morning. How things go.` : `${a.who} is still quicker into the slow corners. We have three ideas left. Two are good.`)], on: (c, a) => stand(c, a.ahead ? 3 : -2) },
  beatThree: { from: "Team principal", kind: "team", title: () => "Ahead at home", d: "quiet", text: [
    (a) => `You have been in front of ${a.who} three times in a row. You could ask for things now. Most drivers do.`,
    (a) => `Three races, three times ahead of ${a.who}. There is one set of new parts for ${a.next}. Do you want to raise it?`],
    choices: [["ask", "Ask for the new parts", (c, a) => { c.me.parts = 1; stand(c, -2); mood(c, a.id, 0.5); later(c, 2, "partsBack", a); }], ["quiet", "Say nothing", (c, a) => { stand(c, 3); mood(c, a.id, -0.2); later(c, 4, "quietBack", a); }]] },
  partsBack: { from: "Chief mechanic", kind: "team", title: () => "The new parts", text: [
    (a) => `Your new parts work. ${a.who} came to look at them, twice, with a tape measure.`, (a) => `New parts are on and hold. ${a.who} gets the next set, the boss promised it in writing.`], on: (c) => { mine(c).money -= 1; } },
  quietBack: { from: "Team principal", kind: "team", title: () => "You did not ask", text: [
    (a) => `You could have asked for the new parts and did not. They went on both cars in the end. I prefer a garage like that.`, (a) => `${a.who} told me you never mentioned the three races. I mention it now, so that somebody did.`], on: (c) => push(mine(c), "aero", 1) },
  title: { from: "Race engineer", kind: "moment", title: () => "The sums", d: "steady", text: [
    (a) => `${a.left} to go and ${a.gap ? `${a.gap} points between you and first` : "you are in front"}. I can turn the engine up until the end, or make it last. Both can win this.`,
    (a) => `I did the sums on a napkin. ${a.gap ? `${a.gap} points to find` : "We lead"}, ${a.left} left. Do we push the engine or protect it?`],
    choices: [["attack", "Turn it up", (c, a) => { c.me.mode = "attack"; later(c, 2, "titleBack", { ...a, mode: "attack" }); }], ["steady", "Make it last", (c, a) => { c.me.mode = "steady"; later(c, 2, "titleBack", { ...a, mode: "steady" }); }]] },
  titleBack: { from: "Race engineer", kind: "car", title: () => "The engine", text: [
    (a) => (a.mode === "attack" ? `The engine runs hot, as we asked it to. I listen to it at night. It is still answering.` : `The engine is in better shape than it should be at this point. That may be worth more than it looks.`),
    (a) => (a.mode === "attack" ? `We found metal in the oil. Not much. With these settings I expected some.` : `Every other garage is counting its engines. We are not. Thank your right foot.`)], on: (c, a) => { stand(c, a.mode === "attack" ? -1 : 1); } },

  mechanic: { from: "Press office", kind: "team", title: () => "Whose fault", d: "team", text: [
    (a) => `The ${a.why} in ${a.at} was our mistake, a mechanic's, and the reporters know it. They will ask you for a name.`,
    (a) => `One of the crew did not tighten what had to be tight in ${a.at}. The ${a.why} did the rest. What do we tell people?`],
    choices: [["team", "We win and lose together", (c, a) => { stand(c, 2); later(c, 3, "mechStay", a); }], ["name", "Say who it was", (c, a) => { rep(c, 1); stand(c, -4); later(c, 3, "mechGone", a); }]] },
  mechStay: { from: "Chief mechanic", kind: "team", title: () => "The one from that day", text: [
    (a) => `You never gave them the name after ${a.at}. That mechanic now checks every car twice, yours three times.`, (a) => `The mechanic from ${a.at} asked to lead the stop practice. I said yes. It is going well.`], on: (c) => push(mine(c), "pit", 4) },
  mechGone: { from: "Chief mechanic", kind: "team", title: () => "An empty locker", text: [
    (a) => `The mechanic you named after ${a.at} has signed with ${a.other}. Good hands, one bad day. We are one short.`, (a) => `${a.other} has a new mechanic. You know the name, you told everybody in ${a.at}.`], on: (c, a) => { push(mine(c), "pit", -3); push(c.teams[a.otherId], "pit", 2); } },
  sponsor: { from: "Sponsors", kind: "money", title: () => "A small wish", d: "no", text: [
    (a) => `Our guests come to ${a.next}. They would love to see you ${a.wish}. If you promise it, we print it.`, (a) => `We have a film crew in ${a.next}. The script says you ${a.wish}. Can you promise that?`, (a) => `The board has a bet on ${a.next}: that you ${a.wish}. They asked if you would give your word.`],
    choices: [["yes", "Promise it", (c, a) => { mine(c).money += 1; c.promises.push({ k: "sponsor", at: c.abs, goal: a.goal, id: a.id ?? null, place: a.place ?? 0, wish: a.wish }); }], ["no", "Promise nothing", (c) => { mine(c).money -= 1; }]] },
  sponsorKept: { from: "Sponsors", kind: "money", title: () => "As promised", text: [
    (a) => `You said you would ${a.wish}, and in ${a.at} you did. The money for next month is already on its way.`, (a) => `Our guests in ${a.at} went home hoarse. We have raised our share.`, (a) => `${a.at} was what you promised. We like people we can plan with.`], on: (c) => { rep(c, 2); stand(c, 2); mine(c).money += 4; } },
  sponsorBroken: { from: "Sponsors", kind: "money", title: () => "About your promise", text: [
    (a) => `You promised to ${a.wish}. In ${a.at} that did not happen. We had printed it.`, (a) => `The film from ${a.at} has no ending now. We will use the part where you wave.`, (a) => `We had a promise for ${a.at}. Next time, promise less.`], on: (c) => { rep(c, -2); stand(c, -2); mine(c).money -= 2; } },

  points: { from: "Stewards", kind: "rules", title: (a) => `${a.n} penalty points`, d: "take", text: [
    (a) => `You have ${a.n} penalty points, and ${a.most} mean a race at home. You may explain yourself at a hearing. It takes a day your team will miss.`, (a) => `Your record shows ${a.n} points of ${a.most}. A hearing is possible. So is driving with more care.`],
    choices: [["hear", "Ask for a hearing", (c, a) => { const own = c.pp.player ?? []; if (own[0]) own[0][1] -= 1; stand(c, -2); later(c, 2, "pointsBack", { ...a, heard: 1 }); }], ["take", "Accept them", (c, a) => { rep(c, 1); later(c, 2, "pointsBack", { ...a, heard: 0 }); }]] },
  pointsBack: { from: "Stewards", kind: "rules", title: () => "Your record", text: [
    (a) => (a.heard ? `After the hearing one point was taken off. We were asked to add that there will not be a second hearing like it.` : `You accepted your points without a word. This has been noted, as rare things are.`)], on: (c, a) => rep(c, a.heard ? -1 : 1) },
  ban: { from: "Stewards", kind: "rules", title: () => "One race at home", text: [
    (a) => `With ${a.n} points your licence rests for the next race, ${a.next}. ${a.sub ? `${a.sub} takes your seat.` : "Your seat stays empty."}`, (a) => `${a.next} takes place without you. The points are cleared after that. ${a.sub ? `${a.sub} will drive your car.` : "Nobody will drive your car."}`], on: (c) => { rep(c, -4); stand(c, -5); } },
  banned: { from: "Race control", kind: "news", title: (a) => `${a.who} sits out`, text: [
    (a) => `${a.who} has collected too many penalty points and misses ${a.next}.`, (a) => `No licence for ${a.who} in ${a.next}: the stewards have counted to the end of the list.`] },
  hurtNews: { from: "Race control", kind: "news", title: (a) => `${a.who} out`, text: [
    (a) => `${a.who} was hurt in ${a.at} and will miss ${a.n === 1 ? "the next race" : `${a.n} races`}.${a.sub ? ` ${a.sub} steps in.` : " No reserve is free, the seat stays empty."}`,
    (a) => `The doctors keep ${a.who} at home after ${a.at}, for ${a.n === 1 ? "one race" : `${a.n} races`}.${a.sub ? ` ${a.sub} takes over the car.` : ` ${a.team} runs one car.`}`,
    (a) => `The race in ${a.at} ended in the medical centre for ${a.who}.${a.sub ? ` In the car instead: ${a.sub}.` : " The car stays in the truck."}`] },
  hurtMe: { from: "Team doctor", kind: "moment", title: () => "Your ribs", d: "rest", text: [
    (a) => `I have seen your pictures from ${a.at}. You can drive in ${a.next} if you insist, and it will hurt. I would stay at home for one race.`, (a) => `Two ribs, both yours, from ${a.at}. ${a.next} is possible with tape. I do not recommend it.`],
    choices: [["rest", "Stay at home once", (c) => { c.away.player = { n: 1, why: "injured" }; rep(c, -0.5); }], ["race", "Drive", (c, a) => { rep(c, 1); stand(c, 2); c.me.sore = 2; later(c, 2, "sore", a); }]] },
  sore: { from: "Team doctor", kind: "moment", title: () => "You drove anyway", text: [
    (a) => `It has healed, slowly and a little crooked. ${a.at} will tell you when it rains.`, () => `The ribs are fine again. I have told the team they were lucky. I tell you the same.`] },

  engine: { from: "Chief mechanic", kind: "car", title: () => "The engine is tired", d: "new", text: [
    (a) => `The last engine we are allowed has done its distance. A new one costs ten places on the grid in ${a.next}. The old one may hold. May.`, (a) => `For ${a.next} I can fit a new engine, which is one too many: ten places back. Or we run this one and listen closely.`,
      (a) => `Ten places back in ${a.next} with a new engine, or the old one and crossed fingers. I have put both on the table.`, (a) => `${a.next} is hard on engines and ours is worn out. New means ten places. Old means hoping.`],
    choices: [["new", "Fit the new one", (c) => { c.parts.player.run = 0; stand(c, 0.5); }], ["run", "Run the old one", (c) => { c.parts.player.run = 1; stand(c, -0.5); }]] },
  gearbox: { from: "Chief mechanic", kind: "car", title: () => "New gearbox", text: [
    (a) => `The gearbox is finished and the next one is beyond the limit. Five places back in ${a.next}.`, (a) => `I changed the gearbox. It is one more than the rules give us, so ${a.next} starts five places further back.`, (a) => `Third gear was hanging on by habit. New gearbox, five places on the grid in ${a.next}.`] },

  develop: { from: "Technical director", kind: "team", title: () => "Where we put our time", d: "aero", text: [
    (a) => `There is money for one thing before the break. You drive it, so you get a say. What holds you up most?`, (a) => `I have four drawings and can build one. The bosses agreed to ask you.`, (a) => `After ${a.at} we sat down with your data. One area gets the work. Which?`],
    choices: Object.keys(AREAS).map((k) => [k, { power: "Engine", aero: "Bodywork", grip: "Suspension", rel: "Reliability" }[k], (c, a) => { push(mine(c), k); if (k !== "rel") mine(c).on = k; later(c, 3, "developed", { ...a, k }); }]) },
  developed: { from: "Technical director", kind: "team", title: (a) => `News about ${AREAS[a.k]}`, text: [
    (a) => (a.ok ? `The work on ${AREAS[a.k]} paid off, and there was something left over. It is on the car.` : `The work on ${AREAS[a.k]} holds, but the second step broke on the test bench. We stop there.`),
    (a) => (a.ok ? `You were right about ${AREAS[a.k]}. I would have picked something else, so I am telling you in writing.` : `I hoped for more from ${AREAS[a.k]}. It is a step, a small one.`)], on: (c, a) => { if (a.ok) push(mine(c), a.k, 2); else mine(c).money -= 1; } },
  rule: { from: "Race control", kind: "news", title: () => "New rules next season", text: [
    (a) => `From next season there are new rules for ${a.area}. All teams start from almost nothing there. Some look pleased.`, (a) => `The new rule book is out. The chapter on ${a.area} has been rewritten, valid from next season.`, (a) => `Next season ${a.area} must be built to new rules. Designers have been seen smiling, accountants have not.`] },
  ruleAsk: { from: "Technical director", kind: "team", title: () => "This car or the next", d: "now", text: [
    (a) => `You have read the new rules for ${a.area}. I can move people to next year's car today. This one would stay as it is, more or less. Your view?`, (a) => `New rules for ${a.area} next year. Whoever starts early wins the winter and loses the autumn. What would you do?`],
    choices: [["next", "Start on the next car", (c, a) => { c.ahead = { ...c.ahead, [c.me.team]: 1 }; later(c, 3, "ruleBack", { ...a, early: 1 }); }], ["now", "Finish this one", (c, a) => { push(mine(c), "aero", 1.5); later(c, 3, "ruleBack", { ...a, early: 0 }); }]] },
  ruleBack: { from: "Technical director", kind: "team", title: () => "From the drawing office", text: [
    (a) => (a.early ? `Next year's car has passed its first crash test. This year's is being fed leftovers, as agreed.` : `We stayed with this car and found a little more. Others are already drawing. We will see in spring.`)], on: (c, a) => stand(c, a.early ? 1 : 2) },

  offer: { from: "Your manager", kind: "contract", title: (a) => `${a.team} called`, d: "no", text: [
    (a) => `${a.team} offers you a seat for ${a.years}. They expect this: ${a.goal}. ${a.bound ? "You would have to break your contract, and people remember that." : "You are free to go."}`,
    (a) => `Lunch with ${a.team}. They paid. On the table: ${a.years}, and the goal reads: ${a.goal}.${a.bound ? " Your contract would have to be broken for it." : ""}`,
    (a) => `I have paper from ${a.team}: ${a.years}. In return: ${a.goal}. ${a.bound ? "Leaving early will cost you some good name." : "Your contract here ends anyway."}`,
    (a) => `${a.team} watched you for a while and now they write: ${a.years}, ${a.goal}. I told them you read slowly.`] },
  renew: { from: "Team principal", kind: "contract", title: () => "Stay with us", d: "yes", text: [
    (a) => `We would like to keep you for ${a.years}. Next season we would ask: ${a.goal}. Think about it, not for too long.`, (a) => `Your contract ends this season. Mine for the next is in your locker: ${a.years}, and ${a.goal}.`, (a) => `I asked the crew about you. They want to keep you, so here it is: ${a.years}. The goal: ${a.goal}.`] },
  dropped: { from: "Team principal", kind: "contract", title: () => "Next season", text: [
    (a) => `I will say it plainly: ${a.team} will not go on with you after this season. You will finish the year with the same car and the same crew.`, (a) => `We have decided to give your seat to somebody else next season. You should hear it from me and not in the paddock.`] },
  signed: { from: "Your manager", kind: "contract", title: (a) => `Signed with ${a.team}`, text: [
    (a) => `It is done. Next season you drive for ${a.team}. Your present team sent a card. It is a polite card.`, (a) => `${a.team} has the contract back, with your name in the right place. Until then you race where you are.`, (a) => `${a.team} it is. Some people here will be short with you for a week. It passes.`] },
  fallback: { from: "Your manager", kind: "contract", title: (a) => `A seat at ${a.team}`, text: [
    (a) => `Nobody in front wanted to wait, but ${a.team} did. It is a small team with an honest car. You race.`, (a) => `I made nine calls. ${a.team} answered the tenth. One year, and nobody there expects wonders.`, (a) => `${a.team} had a free seat and a short conversation. You are still on the grid. That is what counts in this trade.`] },
  champion: { from: "Race control", kind: "news", title: (a) => `${a.who} is champion`, text: [
    (a) => `${a.who} won last season's title with ${a.pts} points, ${a.team} that of the teams.`, (a) => `The cup of the last season went to ${a.who}, ${a.pts} points. The teams' title: ${a.team}.`] },
  moves: { from: "Race control", kind: "news", title: () => "Who sits where", text: [
    (a) => `The winter is over. ${a.list}`, (a) => `Changed overalls: ${a.list}`, (a) => `The entry list is out. ${a.list}`] },
  farewell: { from: "Race control", kind: "news", title: (a) => `${a.who} stops`, text: [
    (a) => `${a.who} has driven the last race. Age ${a.age}. The helmet stays with the team, the rest goes fishing.`, (a) => `After many seasons ${a.who} leaves the grid. Nobody in the paddock could remember it without that name.`, (a) => `${a.who}, ${a.age}, will not be back. The farewell speech took eleven seconds.`] },
};

const sentence = (c, m) => TEXT[m.k].text[m.v](m.a);

/** Puts a message in the box. Gives false when every wording has been used this season: then it stays unsaid, its effect does not. */
export function say(c, k, a = {}, till = c.abs) {
  const T = TEXT[k], n = T.text.length, from = (c.said[k] ?? mix(c.seed, k) % n) % n, old = new Set(c.box.filter((m) => m.k === k).map((m) => sentence(c, m)));
  T.on?.(c, a);
  for (let i = 0; i < n; i++) {
    const m = { id: `${c.season}-${c.serial}`, k, v: (from + i) % n, a, r: Math.min(c.round + 1, c.rounds) };
    if (old.has(sentence(c, m))) continue;
    // The next wording in turn, over the seasons as well; within a season a wording comes back only with other names
    if (i < n - 1 && c.box.some((o) => o.k === k && o.v === m.v)) continue;
    if (T.d) m.till = till;
    c.serial++;
    c.said[k] = m.v + 1;
    c.box.push(m);
    return true;
  }
  return false;
}

/** The answer to an open message. Contracts are signed in campaign-market.js: `sign` does that. */
export function answer(c, m, choice, sign, auto = false) {
  if (m.k === "offer" || m.k === "renew") sign(c, m, choice === "yes");
  else TEXT[m.k].choices.find(([id]) => id === choice)[2](c, m.a);
  m.ch = choice;
  if (auto) m.auto = 1;
}
const CONTRACT = [["yes", "Sign"], ["no", "Decline"]];
export const choicesOf = (m) => (TEXT[m.k].d ? (TEXT[m.k].choices ?? CONTRACT).map(([id, label]) => ({ id, label })) : null);
/** As the page shows it. `choices` is there as long as it can be answered, `chosen` afterwards. */
export function show(c, m) {
  const T = TEXT[m.k], all = choicesOf(m), chosen = m.ch ? { ...all.find((x) => x.id === m.ch), auto: Boolean(m.auto) } : null;
  return { id: m.id, from: T.from, kind: T.kind, title: T.title(m.a), text: sentence(c, m), choices: m.ch ? null : all, chosen, round: m.r };
}

// ---- What a race starts ---------------------------------------------------------------------------------------------

/**
 * After a round. x: { at, next, place (0 without one), state, why, due, contacts: { id: n }, hurt: [{ id, n, sub }], table,
 * mate: { id, place, out }, slow }. Names go into the messages, so that they still read right when somebody has left.
 */
export function tell(c, x, name) {
  const { me } = c, r = luck(c, "story", c.season, c.round), mateName = x.mate?.id ? name(x.mate.id) : "", at = x.at, next = x.next, home = x.state === "classified";
  const last = c.round >= c.rounds, someone = { id: x.mate?.id, who: mateName, at, next };
  // Promises first: they were about this race
  for (const p of c.promises.splice(0)) {
    if (p.k === "order") {
      const broke = home && x.mate?.place && x.place < x.mate.place && x.mate.place - x.place <= 3 && p.id === x.mate.id;
      say(c, broke ? "orderBroken" : "orderKept", { ...someone, id: p.id, who: p.who });
    } else if (p.k === "rival") {
      say(c, home && (!(x.places[p.id] > 0) || x.place < x.places[p.id]) ? "rivalWon" : "rivalLost", { at, who: p.who });
    } else {
      const ahead = p.id && home && (!(x.places[p.id] > 0) || x.place < x.places[p.id]);
      const kept = p.goal === "beat" ? ahead : p.goal === "clean" ? home && !Object.keys(x.contacts).length : home && x.place <= p.place;
      say(c, kept ? "sponsorKept" : "sponsorBroken", { at, wish: p.wish });
    }
  }
  // What was started earlier
  const due = c.later.filter((l) => l.at <= c.abs);
  c.later = c.later.filter((l) => l.at > c.abs);
  for (const l of due) {
    const a = { ...l.a };
    if (l.k === "mateBack") a.ahead = me.duel > 0 ? 1 : 0;
    if (l.k === "developed") a.ok = r() < 0.75 ? 1 : 0;
    say(c, l.k, a);
  }
  if (x.state) {
    if (home && x.place === 1) { if (!me.first.win) { me.first.win = 1; say(c, "firstWin", { at }); } else say(c, "win", { at }); }
    else if (home && x.place <= 3 && !me.first.podium) { me.first.podium = 1; say(c, "firstPodium", { at, place: x.place }); }
    else if (home && x.place <= 10 && !me.first.point) { me.first.point = 1; say(c, "firstPoint", { at, place: x.place }); }
    else if (home && x.place <= x.due - 6) say(c, "good", { at, place: x.place, due: x.due });
    else if (home && x.place >= x.due + 7) say(c, "bad", { at, place: x.place, due: x.due });
    if (home && x.place <= 3) me.first.podium = 1;
    if (home && x.place <= 10) me.first.point = 1;
    const own = ["gearbox", "hydraulics", "brakes"].includes(x.why) && r() < 0.5, other = c.order[Math.floor(r() * c.order.length)];
    if (!home && x.why && x.why !== "accident") {
      if (own && other !== me.team) say(c, "mechanic", { at, why: x.why, otherId: other, other: teamName(other) }); else if (x.why !== "driver" && x.state === "retired") say(c, "broke", { at, why: x.why });
    }
    me.dry = home ? 0 : me.dry + 1;
    if (me.dry === 3) say(c, "drought", { at });
  }
  for (const h of x.hurt) {
    const a = { ...h, at, who: name(h.id), sub: h.sub ? name(h.sub) : "", team: teamName(h.team) };
    if (x.contacts[h.id]) say(c, "hospital", a); else say(c, "hurtNews", a);
  }
  for (const b of x.banned) if (b.id !== "player") say(c, "banned", { who: name(b.id), next });
  for (const id in x.contacts) {
    c.heat[id] = (c.heat[id] ?? 0) + x.contacts[id];
    if (c.heat[id] >= 2 && !x.hurt.some((h) => h.id === id) && !c.later.some((l) => l.a.id === id)) { say(c, "again", { id, who: name(id), at, n: c.heat[id] }); break; }
  }
  if (last) return;
  if (x.mate?.place || x.mate?.out) {
    if (me.duel === -3) say(c, "mateThree", someone);
    if (me.duel === 3) say(c, "beatThree", someone);
  }
  const mate = x.table.find((t) => t.id === x.mate?.id), you = x.table.find((t) => t.id === "player"), left = c.rounds - c.round, late = c.round >= 0.6 * c.rounds, gap = mate && you ? mate.points - you.points : 0;
  if (late && mate && gap >= 20 && mate.pos <= 5 && you.pos > mate.pos + 1 && r() < 0.5) say(c, "order", { ...someone, gap });
  if (late && mate && gap <= -20 && you.pos <= 5 && r() < 0.5) say(c, "helper", { ...someone, gap: -gap });
  if (left <= Math.max(2, c.rounds / 4) && you?.pos <= 3 && x.table[0].points - you.points <= 8 * left && !me.mode) say(c, "title", { gap: x.table[0].points - you.points, left: left === 1 ? "One race" : `${left} races` });
  if (c.round === Math.round(c.rounds / 2)) say(c, "half", { done: x.goalDone, times: me.goal.times, ok: x.goalDone * 2 >= me.goal.times ? 1 : 0 });
  const asked = [0.25, 0.55].some((s) => c.round === Math.max(1, Math.round(s * c.rounds)));
  if (asked && me.standing >= 52) say(c, "develop", { at });
  if (r() < 2.6 / c.rounds) {
    const rivals = x.table.filter((t) => t.id !== "player" && t.pos < you.pos), aim = rivals.at(-1), kind = Math.floor(3 * r()), place = clamp(Math.round(0.5 * (x.due + (you.avg || x.due))), 3, 20);
    const a = kind === 0 && aim ? { goal: "beat", id: aim.id, wish: `finish ahead of ${aim.name}` } : kind === 1 ? { goal: "clean", wish: "finish without touching anybody" } : { goal: "place", place, wish: `finish ${nth(place)} or better` };
    say(c, "sponsor", { ...a, next });
  }
}
