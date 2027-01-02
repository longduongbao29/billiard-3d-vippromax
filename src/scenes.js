// The places the table can stand in. Each is a folder of assets made by tools/room; the first one is the default.
export const SCENES = [
  { id: 'club', dir: 'room', name: 'Câu lạc bộ', desc: 'Gỗ sẫm, đèn vàng, quầy rượu và lò sưởi của một câu lạc bộ cũ.' },
  { id: 'saigon', dir: 'room-saigon', name: 'Quán bi-a', desc: 'Gạch bông, đèn neon, ghế nhựa và con phố đêm sau mưa ngoài cửa.' },
  { id: 'rooftop', dir: 'room-rooftop', name: 'Sân thượng', desc: 'Trên nóc nhà cao tầng, đèn dây vàng giữa muôn ô cửa sáng của thành phố.' },
  { id: 'beach', dir: 'room-beach', name: 'Biệt thự biển', desc: 'Hiên gỗ sát biển, những phút cuối của hoàng hôn.' },
];
export const sceneOf = (id) => SCENES.find((s) => s.id === id) || SCENES[0];
