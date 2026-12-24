// Cue designs. Looks only: nothing here may change how a shot plays. scene.js turns this data into canvas textures.
// wood: { base, grain, figure: 'straight' | 'birdseye' | 'burl' | 'carbon' }
// points: { style: 'splice' | 'sharp' | 'diamond', color, veneer: [outer..inner] }  (4 around the cue)
// wrap: { type: 'linen' | 'leather' | 'none', base, fleck }   rings: colours of the thin rings at both ends of the wrap
const wood = (base, grain, figure = 'straight') => ({ base, grain, figure });
const MAPLE = wood('#e6c48c', '#a9773c');

export const CUES = [
  {
    id: 'maple', name: 'Phong cổ điển', desc: 'Cán gỗ hồng mộc, bốn mũi phong, tay cầm chỉ lanh đốm.',
    tip: '#2f6cc4', ferrule: '#f3efe3', shaft: MAPLE, joint: { color: '#c9ced4', metal: 0.9 }, rings: ['#e9e4d4', '#14100e'],
    forearm: wood('#4c2012', '#24090a'), points: { style: 'sharp', color: '#e2bd80', veneer: ['#111111', '#e9e4d4'] },
    wrap: { type: 'linen', base: '#1b1b1d', fleck: '#d8d5cc' }, sleeve: wood('#4c2012', '#24090a'), cap: '#ece7da', bumper: '#0b0b0b',
  },
  {
    id: 'ebony', name: 'Mun đen', desc: 'Gỗ mun khảm trám trắng ngà, khâu đồng thau, tay cầm da đen.',
    tip: '#2f6cc4', ferrule: '#f3efe3', shaft: wood('#eacb95', '#b58448'), joint: { color: '#c9a24e', metal: 0.85 }, rings: ['#c9a24e'],
    forearm: wood('#141110', '#2c221d'), points: { style: 'diamond', color: '#eee8d8', veneer: ['#c9a24e'] },
    wrap: { type: 'leather', base: '#17130f', fleck: '#3a322b' }, sleeve: wood('#141110', '#2c221d'), cap: '#141110', bumper: '#0b0b0b',
  },
  {
    id: 'rosewood', name: 'Hồng mộc', desc: 'Hồng mộc vân đậm, tay cầm da nâu, khâu đồng đỏ.',
    tip: '#2f6cc4', ferrule: '#efe6cf', shaft: wood('#dcae6c', '#96602c'), joint: { color: '#c48a52', metal: 0.85 }, rings: ['#c48a52', '#1a0c08', '#c48a52'],
    forearm: wood('#70261a', '#2b0b08'), points: null,
    wrap: { type: 'leather', base: '#5e3318', fleck: '#8d5a33' }, sleeve: wood('#70261a', '#2b0b08'), cap: '#1a0c08', bumper: '#120c0a',
  },
  {
    id: 'sneaky', name: 'Ghép mũi cổ', desc: 'Kiểu cơ nhà trơn: phong sáng ghép bốn mũi gỗ tím, không quấn.',
    tip: '#3b7ad0', ferrule: '#e8dcc0', shaft: wood('#e2b87a', '#9c6a34'), joint: { color: '#e2b87a', metal: 0 }, rings: ['#5a2035'],
    forearm: wood('#e2b87a', '#9c6a34'), points: { style: 'splice', color: '#4b1730', veneer: ['#1d7a4f', '#f0e7cf'] },
    wrap: { type: 'none' }, sleeve: wood('#4b1730', '#210a15'), cap: '#e8dcc0', bumper: '#3a2a20',
  },
  {
    id: 'carbon', name: 'Sợi carbon', desc: 'Ngọn carbon dệt đen, khâu đỏ, tay cầm cao su nhám.',
    tip: '#27855c', ferrule: '#1c1d20', shaft: wood('#17181b', '#3c4047', 'carbon'), joint: { color: '#2a2d31', metal: 0.9 }, rings: ['#c9252d'],
    forearm: wood('#121316', '#34383f', 'carbon'), points: { style: 'sharp', color: '#b81f28', veneer: ['#d9dde2'] },
    wrap: { type: 'leather', base: '#0e0e10', fleck: '#2e3034' }, sleeve: wood('#121316', '#34383f', 'carbon'), cap: '#c9252d', bumper: '#08080a',
  },
  {
    id: 'cocobolo', name: 'Cocobolo', desc: 'Gỗ cocobolo cam nâu vân xoáy, để mộc không quấn.',
    tip: '#2f6cc4', ferrule: '#f3efe3', shaft: wood('#e8c58a', '#ad7c40'), joint: { color: '#1b100a', metal: 0.2 }, rings: ['#e8c58a'],
    forearm: wood('#a44d1c', '#2a0e06', 'burl'), points: null,
    wrap: { type: 'none' }, sleeve: wood('#a44d1c', '#2a0e06', 'burl'), cap: '#1b100a', bumper: '#0e0a08',
  },
  {
    id: 'birdseye', name: 'Mắt chim lam', desc: 'Phong mắt chim nhuộm lam, mũi mun viền bạc, chỉ lanh xanh.',
    tip: '#2f6cc4', ferrule: '#f3efe3', shaft: wood('#ecd3a4', '#ba9058'), joint: { color: '#d3d7dc', metal: 0.9 }, rings: ['#d3d7dc', '#10131c'],
    forearm: wood('#2c5f9e', '#0d2448', 'birdseye'), points: { style: 'sharp', color: '#14151b', veneer: ['#d3d7dc'] },
    wrap: { type: 'linen', base: '#14315c', fleck: '#dfe6ee' }, sleeve: wood('#2c5f9e', '#0d2448', 'birdseye'), cap: '#e9e4d4', bumper: '#0b0b0b',
  },
  {
    id: 'pearl', name: 'Khảm xà cừ', desc: 'Nền đen khảm trám xà cừ, tay cầm chỉ lanh trắng.',
    tip: '#2f6cc4', ferrule: '#f7f4ea', shaft: wood('#efd6a6', '#bf955c'), joint: { color: '#dfe3e8', metal: 0.95 }, rings: ['#bfe3dc', '#101012', '#bfe3dc'],
    forearm: wood('#101113', '#1f2226'), points: { style: 'diamond', color: '#cfeee6', veneer: ['#f4f1e8', '#7fa8b8'] },
    wrap: { type: 'linen', base: '#d9d5c8', fleck: '#33333a' }, sleeve: wood('#101113', '#1f2226'), cap: '#f4f1e8', bumper: '#0b0b0b',
  },
  {
    id: 'royal', name: 'Hoàng gia', desc: 'Gỗ đỏ rượu vang, mũi vàng nhiều lớp, da màu mật.',
    tip: '#2f6cc4', ferrule: '#f3efe3', shaft: MAPLE, joint: { color: '#d8ae4e', metal: 0.95 }, rings: ['#d8ae4e', '#2a0509', '#d8ae4e'],
    forearm: wood('#6d0f1a', '#2a0308'), points: { style: 'splice', color: '#d8ae4e', veneer: ['#111111', '#f3efe3'] },
    wrap: { type: 'leather', base: '#a26a32', fleck: '#d29b5c' }, sleeve: wood('#6d0f1a', '#2a0308'), cap: '#d8ae4e', bumper: '#140808',
  },
  {
    id: 'jade', name: 'Lục bảo', desc: 'Phong nhuộm xanh lục, mũi trắng viền mun, chỉ lanh tối.',
    tip: '#2f6cc4', ferrule: '#f3efe3', shaft: wood('#e9cc98', '#b0854c'), joint: { color: '#b9bec4', metal: 0.9 }, rings: ['#f0ead8', '#0d0d0d'],
    forearm: wood('#15724f', '#06301f', 'burl'), points: { style: 'sharp', color: '#f0ead8', veneer: ['#0d0d0d'] },
    wrap: { type: 'linen', base: '#10231c', fleck: '#8fb7a4' }, sleeve: wood('#15724f', '#06301f', 'burl'), cap: '#f0ead8', bumper: '#0b0b0b',
  },
  {
    id: 'ivory', name: 'Trắng ngà', desc: 'Thân trắng ngà hiện đại, mũi đen mảnh, da đen.',
    tip: '#c2484f', ferrule: '#ffffff', shaft: wood('#f1ddb4', '#c6a06a'), joint: { color: '#22252a', metal: 0.8 }, rings: ['#17181b'],
    forearm: wood('#ece7da', '#c9c1ad'), points: { style: 'sharp', color: '#17181b', veneer: ['#8d929a'] },
    wrap: { type: 'leather', base: '#141416', fleck: '#35363b' }, sleeve: wood('#ece7da', '#c9c1ad'), cap: '#17181b', bumper: '#0b0b0b',
  },
  {
    id: 'walnut', name: 'Óc chó mộc', desc: 'Gỗ óc chó mộc, trám phong, khâu đồng đỏ, không quấn.',
    tip: '#7b5a3a', ferrule: '#e8dcc0', shaft: wood('#c9975a', '#7c5026'), joint: { color: '#b56b45', metal: 0.85 }, rings: ['#b56b45'],
    forearm: wood('#5a3a22', '#1f1209', 'burl'), points: { style: 'diamond', color: '#e6c48c', veneer: ['#1f1209'] },
    wrap: { type: 'none' }, sleeve: wood('#5a3a22', '#1f1209', 'burl'), cap: '#b56b45', bumper: '#120c0a',
  },
];
