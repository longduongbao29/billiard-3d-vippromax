// Well-known green-screen memes, shown from the free previews of creatorset.com. The clips belong to other people: none is in the
// app. Each one is fetched when it is first seen in the picker and then kept on this device.
const S = 'https://shop.creatorset.com/cdn/shop/videos/c/vp/', R = 'https://pub-cf07d622f8334f09823fc9fa0ee62073.r2.dev/products/media/';
/** [key, name, clip address, voice]. voice: a better sound for the picture, cut out of another clip: { clip, from, to } (s), and where the
 *  picture begins. The huh cat's own clip has three meows and no "huh?"; the one with the goat has it. */
export const CATALOG = [
  ['huh', 'Huh?', S + '867c6ab867d0414680a941b12e2727da/867c6ab867d0414680a941b12e2727da.SD-480p-0.9Mbps-19661612.mp4', { clip: 'goat', from: 2.6, to: 3.25, picture: 2.1 }],
  ['clap', 'Vỗ tay cười', R + 'decb9537-93a8-4a5a-86d8-40569603a525/0-black-cat-clapping-and-smiling-meme-gs.web.mp4'],
  ['head', 'Ôm đầu', S + '20b0677232dc4312aa831ee2dcb32380/20b0677232dc4312aa831ee2dcb32380.SD-480p-1.5Mbps-32419801.mp4'],
  ['scuba', 'Mèo con scuba', S + '0b8621356bb94bd39c769f296c4b9e4c/0b8621356bb94bd39c769f296c4b9e4c.SD-480p-1.2Mbps-79982908.mp4'],
  ['argue', 'Cãi nhau', S + 'a29d7295e2494a7381a050dafb4b56a4/a29d7295e2494a7381a050dafb4b56a4.SD-480p-1.5Mbps-25516721.mp4'],
  ['goat', 'Dê với Huh', S + 'ef034201ff0f43a99953a6267c70a85f/ef034201ff0f43a99953a6267c70a85f.SD-480p-1.5Mbps-22079358.mp4'],
  ['tiki', 'Hoảng loạn', R + '642c0692-cefc-489e-969e-188dccf2c52c/0-tiki-tiki-cat-panicking-meme-green-screen.web.mp4'],
  ['smile', 'Cười mỉm', S + '22e79ed22fc24778be2b699807f532d1/22e79ed22fc24778be2b699807f532d1.SD-480p-1.5Mbps-58649425.mp4'],
  ['side', 'Liếc xéo', S + 'dbd300b2be674573a0fdf8c39abeb8bc/dbd300b2be674573a0fdf8c39abeb8bc.SD-480p-1.0Mbps-22988110.mp4'],
  ['box', 'Đấm bốc', S + 'eefe5f6bdc1b42e6b1449384457cfa5c/eefe5f6bdc1b42e6b1449384457cfa5c.SD-480p-1.5Mbps-25023627.mp4'],
  ['pet', 'Xoa đầu', S + '82b98805140b43898e2a5eca2ff51f32/82b98805140b43898e2a5eca2ff51f32.SD-480p-1.5Mbps-70403800.mp4'],
  ['doglaser', 'Chó sủa laser', S + 'd3d14fb4510d45f8aa6ec067f62e48e0/d3d14fb4510d45f8aa6ec067f62e48e0.SD-480p-1.5Mbps-85142853.mp4'],
];

/** The bytes of a catalogue clip. The page itself has no network access: the Electron main process or Capacitor's native HTTP does it. */
export async function fetchClip(url) {
  if (window.memeClip) return new Blob([await window.memeClip(url)], { type: 'video/mp4' });
  const http = window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.CapacitorHttp;
  if (!http) throw new Error('no network access');
  const r = await http.get({ url, responseType: 'blob', connectTimeout: 15000, readTimeout: 30000 });
  if (r.status !== 200) throw new Error('http ' + r.status);
  const s = atob(r.data), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);   // Uint8Array.from with a function takes many times longer
  return new Blob([b], { type: 'video/mp4' });
}
