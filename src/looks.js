// Table and ball designs. Looks only: nothing here may change how a shot plays. scene.js turns this data into materials and textures.
import { TABLE } from './physics.js';

// cloth, cushion: colours; rail: { wood: [base, dark grain, light grain] } or { paint: colour }, rough, metal; sight: inlays on the rail;
// inlay: the ornament set into the rails and the sides (drawn by scene.js in the colour of the sights); leather: pocket lining
const wood = (base, dark, light, rough = 0.55) => ({ wood: [base, dark, light], rough, metal: 0 });
const paint = (color, rough = 0.25, metal = 0) => ({ paint: color, rough, metal });
export const TABLE_STYLES = [
  { id: 'classic', name: 'Cổ điển', desc: 'Nỉ xanh lá, gỗ gụ đỏ, da đen.', cloth: '#0c6b4c', cushion: '#0b5f44', rail: wood('#4a2112', '#160704', '#8a4a26'), sight: '#e9e3d0', inlay: 'vine', leather: '#0d0b0a' },
  { id: 'tour', name: 'Giải đấu', desc: 'Nỉ xanh dương sáng như trên truyền hình, thành bàn đen mờ.', cloth: '#1273ac', cushion: '#0f659a', rail: paint('#15171a', 0.42), sight: '#f2f2ee', inlay: 'chevron', leather: '#0a0a0b' },
  { id: 'royal', name: 'Hoàng gia', desc: 'Nỉ đỏ rượu, gỗ óc chó sẫm, nút khảm vàng.', cloth: '#7c1527', cushion: '#6d1122', rail: wood('#35200f', '#120803', '#6a4526'), sight: '#e2b450', inlay: 'lotus', leather: '#2a130c' },
  { id: 'oak', name: 'Sồi sáng', desc: 'Gỗ sồi vàng, nỉ xanh rêu, da nâu.', cloth: '#3f6b35', cushion: '#375f2e', rail: wood('#b98a50', '#7a5226', '#dcb67c', 0.6), sight: '#2a1a0e', inlay: 'lattice', leather: '#4a2c17' },
  { id: 'midnight', name: 'Nửa đêm', desc: 'Nỉ xanh than, gỗ mun đen, nút khảm bạc.', cloth: '#1b3566', cushion: '#172e59', rail: wood('#17120f', '#050403', '#3a2c22', 0.45), sight: '#cfd6de', inlay: 'star', leather: '#08080a' },
  { id: 'marble', name: 'Trắng ngọc', desc: 'Thành bàn sơn trắng bóng, nỉ xám khói, viền vàng.', cloth: '#56616b', cushion: '#4c565f', rail: paint('#e4e1da', 0.2), sight: '#c9973a', inlay: 'vine', leather: '#c3b8a4' },
  { id: 'desert', name: 'Sa mạc', desc: 'Nỉ màu cát lạc đà, gỗ hồng đào.', cloth: '#a5804c', cushion: '#937142', rail: wood('#6e2f1a', '#2c0e06', '#a85a34'), sight: '#f3e6c4', inlay: 'star', leather: '#3a1d10' },
  { id: 'violet', name: 'Tím neon', desc: 'Nỉ tím, thành bàn thép xanh đen, nút hồng.', cloth: '#4f2a86', cushion: '#452475', rail: paint('#1c2030', 0.3, 0.55), sight: '#ff6ec7', inlay: 'circuit', leather: '#0d0a16' },
  { id: 'steel', name: 'Thép đen', desc: 'Nỉ xám than, thành bàn kim loại xước, nút đỏ.', cloth: '#33393f', cushion: '#2c3237', rail: paint('#6f767e', 0.36, 0.85), sight: '#e0342b', inlay: 'chevron', leather: '#111214' },
];

// colors: 0 = cue ball, 1-8; 9-15 repeat 1-7 as stripes. Every set keeps the colour family of a number, so that "bi 3 đỏ" stays true
// (pink 4 and light brown 7 are how the real television set looks).
// finish: 'plain' | 'marble' | 'metal' | 'speckle' | 'galaxy' | 'carbon';  body: the light part of stripes;  badge: [disc, number, ring]
const CLASSIC = ['#f4f1e8', '#fbb800', '#0a309c', '#cf120f', '#471778', '#ee5500', '#046a35', '#740f16', '#0b0b0c'];
export const BALL_SETS = [
  { id: 'classic', name: 'Cổ điển', desc: 'Bộ bi quen thuộc, số đen trên nền ngà.', colors: CLASSIC, body: '#f4f0e2', badge: ['#f6f3e8', '#0d0d0f'], dots: '#c4141f', finish: 'plain' },
  { id: 'tv', name: 'Truyền hình', desc: 'Màu sáng dễ phân biệt: bi 4 hồng, bi 7 nâu nhạt.', colors: ['#fbfaf5', '#ffd000', '#0057d8', '#e8201c', '#ff6fa8', '#ff7a1c', '#00924a', '#a8693a', '#101012'], body: '#fbfaf3', badge: ['#ffffff', '#101114', '#101114'], dots: '#0b57c9', finish: 'plain' },
  { id: 'marble', name: 'Cẩm thạch', desc: 'Vân đá chạy khắp mặt bi.', colors: ['#efe9dc', '#d79a12', '#1f4a94', '#a8201c', '#5b2f86', '#c9561a', '#1d6b45', '#6d1c24', '#17181b'], body: '#ece5d6', badge: ['#f4efe2', '#1a1614', '#b89a5a'], dots: '#7a1418', finish: 'marble' },
  { id: 'metal', name: 'Ánh kim', desc: 'Sơn nhũ kim loại, viền số bạc.', colors: ['#e8eaee', '#d9a400', '#1450b4', '#c01818', '#6a2aa0', '#e06010', '#0c7a48', '#84141e', '#202327'], body: '#cfd3d9', badge: ['#e9ebef', '#121417', '#7d858f'], dots: '#1450b4', finish: 'metal' },
  { id: 'pearl', name: 'Ngọc trai', desc: 'Màu dịu, lấm tấm như vỏ sò.', colors: ['#fbf6ee', '#f2cf63', '#5b86cf', '#dc6660', '#9673c4', '#ef9a5c', '#57a883', '#a85e66', '#3a3b42'], body: '#fcf8f1', badge: ['#fffdf8', '#33343a', '#d9c7a4'], dots: '#dc6660', finish: 'speckle' },
  { id: 'galaxy', name: 'Dải ngân hà', desc: 'Nền trời đêm, mỗi số một tinh vân.', colors: ['#f0f2ff', '#ffc531', '#3a6cff', '#ff3b3b', '#a04dff', '#ff7a24', '#19c27a', '#c22b4a', '#0a0b16'], body: '#14152a', badge: ['#0d0e1d', '#ffffff', '#ffffff'], dots: '#5a49d8', finish: 'galaxy' },
  { id: 'carbon', name: 'Carbon', desc: 'Sợi carbon đen, dải màu và số màu.', colors: ['#f2f2ef', '#ffc400', '#2a74ff', '#f02a24', '#9b45e8', '#ff6a13', '#10b060', '#b3323c', '#0e0f11'], body: '#1b1d20', badge: ['#101113', '#f4f4f0', '#f4f4f0'], dots: '#101113', finish: 'carbon' },
  { id: 'ivory', name: 'Ngà cổ', desc: 'Màu trầm ngả vàng như bộ bi trăm năm.', colors: ['#eadcb8', '#c98d1a', '#28406e', '#96281f', '#4d2b55', '#b0531f', '#2f5a3a', '#55201c', '#1b1613'], body: '#e8d9b2', badge: ['#efe3c4', '#2a1a10', '#8a6a3a'], dots: '#96281f', finish: 'speckle' },
];
const find = (list, id) => list.find((x) => x.id === id) || list[0];
export const tableStyle = (id) => find(TABLE_STYLES, id);
export const ballSet = (id) => find(BALL_SETS, id);

let current = BALL_SETS[0], swapped = false;
/** Which set ballColor() answers for, and whether the shooter plays the yellow ball (three-cushion). scene.js keeps both up to date. */
export function setCurrentSet(set) { current = set; }
export function setSwapped(on) { swapped = !!on; }
/** Three-cushion: 0 = white, 1 = yellow, 2 = red, whoever is at the table. */
export const caromColor = (n, set = current) => set.colors[[0, 1, 3][n] ?? 0];
/** A numbered ball of the current set, also while a carom table is up (menus, rules). */
export const poolColor = (id) => current.colors[id > 8 ? id - 8 : id];
/** The colour of a ball as it lies on the table now. */
export function ballColor(id) {
  if (TABLE.kind === 'carom') return caromColor(swapped && id < 2 ? 1 - id : id);
  return poolColor(id);
}
