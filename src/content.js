// Beginner tips and the rules as this app enforces them. Pure data.
// `figure` is a table diagram in a 220x120 box (cloth: x 10..210, y 10..110), drawn by menu.js:
//   balls [x, y, id, moveTo?] ('moveTo' = waypoints the ball is animated through), ghost [x, y],
//   lines [x1, y1, x2, y2, style] (aim | obj | cue | alt | bad), zone [x, y, r], labels [x, y, text].
// A string value names a drawing that is not a table seen from above.

export const TIPS = [
  {
    id: 'stance', title: 'Tư thế: vững trước, ngắm sau', photos: [
      { src: './assets/photos/stance-side-full.jpg', alt: "Nhìn ngang: gập người từ hông, lưng dài và phẳng, đầu hạ xuống phía trên cây cơ, tay trước duỗi ra.", credit: "Ảnh: DerHexer, Wikimedia Commons · CC BY-SA 4.0 (đã cắt khung)" },
    ], level: 'Cơ bản', room: 'lessons', figure: 'stance',
    body: [
      'Đứng sau bi cái, nhìn đường bi trước khi cúi xuống. Đặt chân sau (cùng bên tay cầm cơ) ngay trên đường ngắm, chân trước bước chéo lên rộng bằng vai.',
      'Cúi từ hông, cằm ở ngay trên đường cơ. Khi đã xuống bộ, chỉ còn cẳng tay cầm cơ được chuyển động.',
      'Kiểm tra: nhờ người khác đẩy nhẹ vai, bạn không bị lắc là được.',
    ],
  },
  {
    id: 'bridge', title: 'Cầu tay chắc như bàn đỡ', photos: [
      { src: './assets/photos/bridge-open-v.jpg', alt: "Cầu tay mở: các ngón xòe và tì xuống vải, ngón cái nâng lên cạnh ngón trỏ, cơ trượt trong rãnh giữa hai ngón.", credit: "Ảnh: DerHexer, Wikimedia Commons · CC BY-SA 4.0 (đã cắt khung)" },
    ], level: 'Cơ bản', room: 'lessons',
    body: [
      'Cầu tay mở (chữ V giữa ngón cái và ngón trỏ) là kiểu nên học đầu tiên: dễ làm, nhìn rõ đường cơ.',
      'Xòe các ngón, ấn gốc bàn tay và đầu ngón xuống vải. Khoảng cách từ cầu tay đến bi cái khoảng 20–25 cm.',
      'Muốn đánh cao hay thấp, nâng hoặc hạ cả bàn tay, đừng chúc đuôi cơ.',
    ],
  },
  {
    id: 'grip', title: 'Cầm cơ lỏng tay', photos: [
      { src: './assets/photos/grip-loose.jpg', alt: "Bàn tay ôm nhẹ quanh cơ, không siết thành nắm đấm: cơ nằm trên các ngón tay, cổ tay thả xuống.", credit: "Ảnh: Erwin Dionisio, Wikimedia Commons · CC BY-SA 4.0 (đã cắt khung)" },
    ], level: 'Cơ bản', room: 'lessons',
    body: [
      'Giữ cơ bằng ngón cái, trỏ và giữa; hai ngón còn lại chỉ tựa nhẹ. Siết chặt làm cơ lệch ở đúng lúc chạm bi.',
      'Khi đầu cơ chạm bi cái, cẳng tay nên gần vuông góc với cơ. Tìm điểm cầm theo đó, thường lùi sau điểm cân bằng khoảng một gang tay.',
    ],
  },
  {
    id: 'stroke', title: 'Ra cơ như con lắc', photoMode: 'swap', photos: [
      { src: './assets/photos/stroke-back.jpg', alt: "Kéo cơ về: cẳng tay đưa ra sau, đầu và cầu tay đứng yên.", credit: "Ảnh: DerHexer, Wikimedia Commons · CC BY-SA 4.0 (đã cắt khung)" },
      { src: './assets/photos/stroke-through.jpg', alt: "Đẩy qua bi: cẳng tay đi tới, tay cầm về sát ngực. So với ảnh trước, cầu tay vẫn ở nguyên chỗ cũ.", credit: "Ảnh: DerHexer, Wikimedia Commons · CC BY-SA 4.0 (đã cắt khung)" },
    ], level: 'Cơ bản', room: 'lessons', figure: 'stroke',
    body: [
      'Khuỷu tay đứng yên, cẳng tay đung đưa như con lắc. Kéo cơ về chậm, dừng một nhịp, rồi đưa tới đều và xuyên qua bi cái.',
      'Đừng giật. Lực đến từ tốc độ đều, không phải từ cú thúc ở cuối.',
      'Đánh xong giữ nguyên tư thế đến khi bi dừng hoặc rơi lỗ: bạn sẽ thấy ngay mình có lệch cơ không.',
    ],
  },
  {
    id: 'routine', title: 'Quy trình trước mỗi cú', photos: [
      { src: './assets/photos/stance-chin-side.jpg', alt: "Cằm gần như chạm cơ, mắt nhìn dọc theo thân cơ ra phía trước.", credit: "Ảnh: Martin Rulsch, Wikimedia Commons · CC BY-SA 4.0 (đã cắt khung)" },
    ], level: 'Cơ bản', room: 'lessons',
    body: [
      '1. Chọn bi và lỗ. 2. Quyết định bi cái sẽ dừng ở đâu. 3. Đứng thẳng ngắm đường. 4. Xuống bộ. 5. Nhấp cơ vài lần. 6. Ra cơ. 7. Giữ yên.',
      'Nếu đang cúi mà thấy phân vân, đứng dậy làm lại từ đầu. Đừng chỉnh hướng khi người đã cúi.',
      'Làm đúng cùng một quy trình cho cả cú dễ lẫn cú khó.',
    ],
  },
  {
    id: 'ghost', title: 'Ngắm bằng bi ma', level: 'Cơ bản', room: 'aim',
    figure: { balls: [[50, 76, 0, [[132, 60], [132, 60]]], [140, 55, 1, [[206, 12], [206, 12]]]], ghost: [132.4, 59.9], lines: [[140, 55, 209, 11, 'obj'], [50, 76, 132.4, 59.9, 'aim']] },
    body: [
      'Kẻ tưởng tượng một đường từ lỗ xuyên qua tâm bi mục tiêu. Đặt một “bi ma” chạm vào bi mục tiêu trên đường đó, phía đối diện lỗ.',
      'Ngắm cho tâm bi cái đi tới đúng tâm bi ma, không phải ngắm vào chỗ muốn chạm trên bi thật.',
      'Góc càng mỏng, sai số càng lớn; tập cú thẳng và cú góc nhỏ trước.',
    ],
  },
  {
    id: 'half', title: 'Nửa bi: mốc 30°', level: 'Cơ bản', room: 'vision',
    figure: { balls: [[30, 60, 0, [[110, 60], [156, 91]]], [117.8, 55.5, 2, [[117.8, 55.5], [172, 24]]]], ghost: [110, 60], lines: [[30, 60, 110, 60, 'aim'], [117.8, 55.5, 178, 21, 'obj'], [110, 60, 156, 91, 'cue']], labels: [[52, 52, 'nửa bi'], [164, 96, 'khoảng 30°']] },
    body: [
      'Nửa bi nghĩa là đường đi của tâm bi cái nhắm đúng vào mép bi mục tiêu. Khi đó bi mục tiêu đi lệch khoảng 30° so với hướng ngắm.',
      'Nếu bi cái đang lăn lúc chạm, nó cũng lệch khoảng 30° về phía bên kia. Con số này khá ổn định từ khoảng 1/4 đến 3/4 bi.',
      'Đây là mốc tốt nhất để đoán góc: dày hơn nửa bi thì bi mục tiêu đi dưới 30°, mỏng hơn thì trên 30°.',
    ],
  },
  {
    id: 'speed', title: 'Kiểm soát lực', level: 'Cơ bản', room: 'drills',
    figure: { balls: [[40, 60, 0, [[160, 60], [160, 60]]]], lines: [[40, 60, 152, 60, 'cue']], zone: [160, 60, 14] },
    body: [
      'Người mới thường đánh quá mạnh. Lực vừa đủ giúp miệng lỗ “dễ tính” hơn và bi cái không chạy lung tung.',
      'Tập ba mức trước: nhẹ (đi nửa bàn), vừa (đi hết bàn), mạnh (đi hết bàn rồi quay lại).',
      'Đổi lực bằng độ dài cú kéo cơ, giữ nhịp ra cơ như nhau.',
    ],
  },
  {
    id: 'spinY', title: 'Đứng, đẩy, kéo', level: 'Cơ bản', room: 'lessons',
    figure: { balls: [[50, 30, 0, [[111, 30], [160, 30]]], [120, 30, 1, [[120, 30], [196, 30]]], [50, 62, 0, [[111, 62], [111, 62]]], [120, 62, 1, [[120, 62], [196, 62]]], [50, 94, 0, [[111, 94], [72, 94]]], [120, 94, 1, [[120, 94], [196, 94]]]], labels: [[30, 20, 'Đẩy (follow)'], [30, 52, 'Đứng (stop)'], [30, 84, 'Kéo (draw)']] },
    body: [
      'Trên cú thẳng: đánh phần trên bi cái thì nó chạy tiếp theo bi mục tiêu; đánh giữa-thấp sao cho bi cái đang trượt không xoáy lúc chạm thì nó đứng lại; đánh thấp đủ lực thì nó lùi về.',
      'Cú đứng (stun) ở góc xiên: bi cái đi theo đường tiếp tuyến, vuông góc 90° với đường đi của bi mục tiêu.',
      'Kéo bi cần đầu cơ xuyên qua bi, không phải đánh thật mạnh. Đánh quá thấp và lưỡng lự sẽ bị trượt cơ.',
    ],
  },
  {
    id: 'nospin', title: 'Khoan dùng áp phê ngang', level: 'Cơ bản', room: 'free',
    figure: { balls: [[36, 60, 0, [[172, 49], [172, 49]]]], lines: [[36, 60, 190, 60, 'alt'], [36, 60, 172, 49, 'bad']], labels: [[130, 76, 'đường ngắm'], [110, 40, 'bi cái thật, áp phê phải']] },
    body: [
      'Đánh lệch trái hoặc phải làm bi cái bị đẩy sang phía ngược lại ngay khi rời cơ (squirt): áp phê phải thì bi lệch trái. Hình vẽ phóng đại cho dễ thấy.',
      'Trên bàn thật, bi còn có thể cong dần trở lại (swerve), và áp phê ngang làm bi mục tiêu bị “ném” lệch khỏi đường tiếp xúc (throw). Ba thứ cộng lại rất khó đoán.',
      'Hãy đánh bi cái trên đường thẳng đứng giữa bi cho đến khi vào lỗ đều tay. Áp phê ngang chủ yếu để đổi hướng bi sau khi chạm băng.',
    ],
  },
  {
    id: 'scratch', title: 'Tránh rơi bi cái', level: 'Cơ bản', room: 'vision',
    figure: { balls: [[48, 100, 0], [100.7, 81.2, 3]], ghost: [92, 79], lines: [[48, 100, 92, 79, 'aim'], [100.7, 81.2, 207, 108, 'obj'], [92, 79, 110, 11, 'bad'], [92, 79, 79, 36, 'cue']], labels: [[134, 24, 'rơi bi cái'], [62, 28, 'kéo nhẹ để tránh']] },
    body: [
      'Trước khi đánh, hỏi: sau khi chạm, bi cái đi đâu? Bắt đầu từ đường tiếp tuyến 90°, rồi cộng thêm đẩy hoặc kéo.',
      'Nếu đường đó dẫn vào lỗ, đổi điểm đánh: đẩy hoặc kéo nhẹ để bi cái rời đường nguy hiểm, hoặc đổi lực.',
      'Coi chừng nhất: cú nửa bi vào lỗ giữa và cú thẳng vào góc có đẩy bi.',
    ],
  },
  {
    id: 'chalk', title: 'Đánh lơ thường xuyên', photos: [
      { src: './assets/photos/chalk-tip.jpg', alt: "Lơ phủ đều trên mặt đầu cơ.", credit: "Ảnh: Fcb981, Wikimedia Commons · CC BY-SA 3.0 (đã cắt khung)" },
    ], level: 'Cơ bản',
    body: [
      'Lơ tạo ma sát giữa đầu cơ và bi cái. Thiếu lơ, đầu cơ dễ trượt, nhất là khi đánh thấp hoặc lệch tâm.',
      'Chà lơ nhẹ qua mép đầu cơ trước hầu hết các cú, như một phần của quy trình. Đừng xoay viên lơ khoan một lỗ ở giữa.',
    ],
  },
  {
    id: 'pattern', title: 'Nghĩ trước ba bi', level: 'Nâng cao', room: 'positions',
    figure: { balls: [[44, 82, 0], [80, 34, 1], [150, 40, 2], [168, 88, 3]], lines: [[44, 82, 80, 34, 'aim'], [80, 34, 120, 70, 'cue'], [120, 70, 150, 40, 'alt'], [150, 40, 206, 14, 'obj']], zone: [120, 70, 12] },
    body: [
      'Chọn bi tiếp theo và vùng đứng cho nó trước khi đánh bi hiện tại.',
      'Xử lý sớm bi khó, bi dính cụm, bi sát băng khi vẫn còn bi dễ để làm “lối thoát”.',
      'Chọn vùng đứng rộng, đường bi cái ngắn và ít chạm băng. Kế hoạch đơn giản thắng kế hoạch đẹp.',
    ],
  },
  {
    id: 'safety', title: 'Biết khi nào thủ', level: 'Nâng cao', room: 'coach',
    figure: { balls: [[56, 40, 0, [[108, 66], [108, 66]]], [117, 70, 9, [[176, 98], [176, 98]]], [96, 76, 4]], lines: [[56, 40, 108, 66, 'aim'], [117, 70, 176, 98, 'obj']], labels: [[72, 100, 'bi che']] },
    body: [
      'Cơ hội vào lỗ thấp thì đừng cố: đẩy bi của mình tới chỗ tốt và giấu bi cái sau một bi khác.',
      'Vẫn phải đúng luật: chạm đúng bi trước, sau đó phải có bi rơi hoặc bi chạm băng.',
      'Một cú thủ tốt thường cho bạn bóng trong tay ở lượt sau.',
    ],
  },
  {
    id: 'break', title: 'Khai cuộc: chính xác hơn sức mạnh', level: 'Nâng cao', room: 'free',
    figure: { balls: [[50, 60, 0, [[138, 60], [100, 60]]], [147, 60, 1], [155, 55.4, 2], [155, 64.6, 9], [163, 50.8, 3], [163, 60, 8], [163, 69.4, 10]], lines: [[50, 60, 138, 60, 'aim']] },
    body: [
      'Đánh trúng tâm bi đầu cụm, thẳng và chắc. Trúng đúng tâm quan trọng hơn đánh hết sức.',
      'Đánh giữa hoặc hơi thấp để bi cái dội lại và đứng ở giữa bàn.',
      'Luật trong app: ít nhất 4 bi chạm băng hoặc có bi rơi, nếu không là lỗi.',
    ],
  },
  {
    id: 'practice', title: 'Kế hoạch tập 30 phút', level: 'Cơ bản', room: 'drills',
    body: [
      '5 phút: đẩy bi cái thẳng dọc bàn cho dội về đúng đầu cơ, để kiểm tra cơ có thẳng.',
      '10 phút: cú thẳng và cú nửa bi. 10 phút: đứng, đẩy, kéo. 5 phút: đánh một ván.',
      'Ghi lại số cú vào trên mỗi 10 lần. Đạt 7/10 thì tăng khoảng cách hoặc góc.',
    ],
  },
];

export const RULES = [
  {
    id: '8ball', title: '8 bi',
    summary: 'Ăn hết nhóm của mình (trơn 1–7 hoặc sọc 9–15), sau đó ăn bi 8 vào đúng lỗ đã gọi.',
    sections: [
      { title: 'Khai cuộc', items: [
        'Ít nhất 4 bi mục tiêu phải chạm băng hoặc có bi rơi lỗ, nếu không là lỗi.',
        'Bi 8 rơi ngay cú khai cuộc được đặt lại, ván đấu tiếp tục.',
        'Ăn được bi ở cú khai cuộc thì đánh tiếp.',
        'Sau cú khai cuộc, bàn còn “mở”: chưa ai có nhóm.',
      ] },
      { title: 'Chia nhóm', items: [
        'Nhóm được định bằng bi đầu tiên ăn hợp lệ sau cú khai cuộc.',
        'Nếu cùng lúc rơi cả bi trơn và bi sọc, lấy nhóm của bi được chạm trước.',
      ] },
      { title: 'Trong ván', items: [
        'Phải chạm bi nhóm mình trước. Khi bàn mở, chạm trước bi nào cũng được trừ bi 8.',
        'Sau khi chạm phải có bi rơi lỗ, hoặc ít nhất một bi chạm băng.',
        'Ăn được bi của mình hợp lệ thì đánh tiếp. Bi đối thủ đã rơi thì nằm luôn dưới lỗ.',
      ] },
      { title: 'Bi 8: thắng và thua', items: [
        'Chỉ được đánh bi 8 khi đã ăn hết nhóm mình. Chọn lỗ trên thanh trận đấu trước khi đánh.',
        'Thắng: bi 8 rơi đúng lỗ đã gọi, không phạm lỗi.',
        'Thua: ăn bi 8 sớm (kể cả cùng cú với bi cuối của nhóm), ăn vào sai lỗ, hoặc ăn bi 8 kèm lỗi.',
      ] },
    ],
  },
  {
    id: '9ball', title: '9 bi',
    summary: 'Luôn chạm bi số nhỏ nhất trên bàn trước. Ai ăn hợp lệ bi 9 thì thắng.',
    sections: [
      { title: 'Khai cuộc', items: [
        'Phải chạm bi 1 trước.',
        'Ít nhất 4 bi mục tiêu phải chạm băng hoặc có bi rơi lỗ, nếu không là lỗi.',
        'Bi 9 rơi hợp lệ ngay cú khai cuộc là thắng.',
        'App không áp dụng cú đẩy (push-out) sau khai cuộc.',
      ] },
      { title: 'Trong ván', items: [
        'Phải chạm bi có số nhỏ nhất trước; sau đó có bi rơi hoặc có bi chạm băng.',
        'Ăn được bất kỳ bi nào hợp lệ thì đánh tiếp, không cần gọi bi hay gọi lỗ.',
      ] },
      { title: 'Thắng và thua', items: [
        'Ăn bi 9 hợp lệ ở bất kỳ lúc nào là thắng, kể cả qua bi kết hợp.',
        'Bi 9 rơi trong cú phạm lỗi hoặc văng khỏi bàn được đặt lại lên bàn. Các bi khác văng ra thì nằm ngoài luôn.',
        'Một người phạm lỗi ba lượt liên tiếp thì thua ván.',
      ] },
    ],
  },
  {
    id: '3cushion', title: '3 băng',
    summary: 'Bàn không lỗ, ba bi. Ghi điểm khi bi của mình chạm băng ít nhất ba lần trước khi chạm bi thứ hai.',
    sections: [
      { title: 'Bàn và bi', items: [
        'Bàn 2,84 × 1,42 m không có lỗ, bi to hơn bi lỗ.',
        'Mỗi người một bi cái: người thứ nhất bi trắng, người thứ hai bi vàng. Bi đỏ là bi chung.',
      ] },
      { title: 'Ghi điểm', items: [
        'Bi của mình phải chạm cả hai bi còn lại.',
        'Trước khi chạm bi thứ hai, nó phải chạm băng ít nhất ba lần. Chạm lại cùng một băng vẫn tính.',
        'Băng có thể đến trước, giữa hoặc sau bi thứ nhất, miễn là trước bi thứ hai.',
        'Mỗi cú được 1 điểm và đánh tiếp. Trượt thì đổi lượt.',
      ] },
      { title: 'Khai cuộc', items: [
        'Bi đỏ ở đầu bàn bên kia, bi đối thủ ở giữa vạch đầu bàn, bi của người khai cuộc nằm cạnh bên.',
        'Chỉ riêng cú khai cuộc phải chạm bi đỏ trước.',
      ] },
      { title: 'Thắng', items: [
        'Đủ 10, 15 hoặc 25 điểm trước là thắng, không có lượt cân cơ.',
        'Trung bình là số điểm chia số lượt cơ. Người mới thường dưới 0,3.',
      ] },
    ],
  },
  {
    id: 'cards', title: 'Bi-a bài',
    summary: 'Mỗi người 7 lá. Ăn bi số nào thì hạ lá số đó. Ai hết bài trước thì thắng.',
    sections: [
      { title: 'Bài và bi', items: [
        'Dùng bộ 52 lá và đủ 15 bi. A là bi 1, 2 đến 10 theo số, J là bi 11, Q là bi 12, K là bi 13.',
        'Bi 14 và 15 là bi mồi, không ứng với lá nào.',
        'Mỗi người chỉ thấy bài của mình. Chạm vào một lá để tìm bi đó trên bàn.',
      ] },
      { title: 'Đánh và hạ bài', items: [
        'Khai cuộc được chạm bất kỳ bi nào: cần 4 bi chạm băng hoặc có bi rơi lỗ.',
        'Sau đó phải chạm trước một bi có trong bài của mình.',
        'Bi rơi lỗ thì cả hai người đều hạ hết các lá mang số đó.',
        'Bi mồi 14, 15 chỉ được đánh sau khi đã hạ ít nhất 1 lá.',
        'Ăn đúng bi thì đánh tiếp.',
      ] },
      { title: 'Phạt', items: [
        'Làm rơi bi không có trong bài của mình: bốc thêm 1 lá và mất lượt.',
        'Phạm lỗi (bi cái rơi lỗ, bi văng khỏi bàn, không chạm bi, chạm sai bi trước, không bi nào chạm băng): bốc thêm 1 lá, đối thủ được đặt bi cái.',
        'Chỉ bốc những lá mà bi của nó còn trên bàn.',
        'Phạm lỗi lần thứ tư trong ván là thua.',
      ] },
      { title: 'Thắng', items: [
        'Hết bài trước là thắng, kể cả khi hết nhờ đối thủ ăn bi.',
        'Nếu cả hai cùng hết bài trong một cú, người vừa đánh thắng.',
        'Luật bi-a bài mỗi nơi chơi một khác; app theo cách chơi 7 lá phổ biến và không có cược tiền.',
      ] },
    ],
  },
  {
    id: 'skills', title: 'Kỹ năng',
    summary: 'Chế độ giải trí: luật vẫn như thường, thêm sáu kỹ năng dùng bằng năng lượng.',
    sections: [
      { title: 'Năng lượng', items: [
        'Bắt đầu với 1, tối đa 6. Mỗi bi ăn hợp lệ bằng cú đánh thường, không nhờ kỹ năng của mình, nạp thêm 1.',
        'Số vạch trên góc mỗi thẻ là năng lượng phải trả. Chỉ trừ khi cú đánh có kỹ năng đó được thực hiện.',
        'Bấm lần nữa vào kỹ năng đang bật để hủy, không mất gì. Kỹ năng chưa đủ năng lượng thì ẩn đi.',
      ] },
      { title: 'Buff mình', items: [
        'Đường ngắm (1): hiện đường ngắm và chỗ bi cái chạm bi mục tiêu. Hủy thì góc ngắm trở về như trước khi bật.',
        'Lỗ hút (2): chọn một lỗ, bi mục tiêu lăn sát miệng lỗ được kéo nhẹ vào. Không hút bi cái.',
        'Phá bi (3): bi cái chạm bi đầu tiên là các bi sát đó bị đẩy tách ra.',
      ] },
      { title: 'Hại đối thủ', items: [
        'Che lỗ (2): lấy tay che một lỗ trong cú tới của đối thủ, bi chạm tay sẽ dội ra như chạm băng.',
        'Rung tay (2): cơ của đối thủ rung nhẹ trong cú tới, phải canh đúng lúc mà đánh.',
      ] },
      { title: 'Linh hoạt: thổi gió', items: [
        'Bật nút Gió, rồi khi bi đang lăn thì vuốt trên bàn: gió đẩy bi theo hướng vuốt. Chạm một cái thì thổi bi ra xa điểm chạm.',
        'Mỗi lần thổi tốn 1, nhiều nhất 2 lần một cú. Chỉ bi đang lăn mới bị thổi, dùng được cho cả cú của mình lẫn của đối thủ.',
      ] },
    ],
  },
  {
    id: 'fouls', title: 'Lỗi và bóng trong tay',
    summary: 'Phạm lỗi thì đối thủ được đặt bi cái ở bất kỳ đâu trên bàn.',
    sections: [
      { title: 'Các lỗi', items: [
        'Bi cái rơi lỗ.',
        'Bi văng khỏi bàn. Đánh quá mạnh thẳng vào băng, nhất là khi có áp phê trên, bi sẽ trèo qua thành.',
        'Không chạm bi nào.',
        'Chạm sai bi trước (8 bi: không phải nhóm mình; 9 bi: không phải bi nhỏ nhất).',
        'Sau khi chạm, không bi nào rơi lỗ và không bi nào chạm băng.',
        'Khai cuộc không đủ 4 bi chạm băng và không ăn được bi.',
      ] },
      { title: 'Bóng trong tay', items: [
        'Kéo bi cái đến vị trí muốn đặt, ở bất kỳ đâu trên bàn, rồi ngắm và đánh.',
        'Không đặt chồng lên bi khác.',
      ] },
      { title: 'Khác với luật giải đấu', items: [
        'Không có cú đẩy (push-out) trong 9 bi.',
        'App chỉ xét những điều ở trên; các lỗi thao tác như chạm tay vào bi không tồn tại.',
      ] },
    ],
  },
];
