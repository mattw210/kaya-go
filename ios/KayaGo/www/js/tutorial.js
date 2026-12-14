/**
 * Interactive Vietnamese Go (Cờ Vây) Academy / Tutorial System
 * 7 progressive hands-on lessons with live playable mini-boards and instant validation.
 */
(function (global) {
  'use strict';

  const { BLACK, WHITE } = global.GoConstants;

  const LESSONS = [
    {
      id: 'basics',
      stepLabel: 'Bài 1 / 7',
      title: 'Bàn cờ & Cách đặt quân',
      subtitle: 'Đặt quân trên giao điểm, Đen luôn đi trước',
      boardSize: 7,
      explanation: [
        'Khác với cờ vua, trong <strong>Cờ Vây</strong> ta đặt quân lên các <strong>giao điểm</strong> của đường kẻ (không đặt vào giữa ô vuông).',
        '<strong>Quân Đen</strong> luôn đi nước đầu tiên, sau đó Đen và Trắng thay phiên nhau đặt mỗi lượt 1 quân.',
        'Quân đã đặt xuống sẽ <strong>đứng yên tại chỗ</strong>, không di chuyển — chúng chỉ rời khỏi bàn khi bị đối phương ăn mất.',
      ],
      task: 'Thực hành: Hãy đặt quân Đen đầu tiên vào chấm tròn chính giữa bàn cờ (gọi là điểm Thiên Nguyên).',
      hintText: 'Click vào giao điểm chính giữa có vòng tròn sáng (tọa độ D4).',
      initialStones: [],
      hintCoord: { x: 3, y: 3 },
      targetMarkers: [{ x: 3, y: 3, text: '★', style: 'target' }],
      showLibertiesOnHover: true,
      validate(engine, x, y) {
        if (x === 3 && y === 3) {
          return {
            passed: true,
            message: 'Chuẩn xác! Bạn vừa đặt quân vào Thiên Nguyên — trung tâm của bàn cờ.',
          };
        }
        return {
          passed: false,
          retry: true,
          message: 'Hãy thử đặt quân đúng vào giao điểm chính giữa (có dấu ★) nhé!',
        };
      },
    },

    {
      id: 'liberties',
      stepLabel: 'Bài 2 / 7',
      title: 'Khí (Liberties) — Hơi thở của quân cờ',
      subtitle: 'Hiểu về Khí để sinh tồn và tấn công',
      boardSize: 7,
      explanation: [
        'Mỗi giao điểm trống nối liền theo 4 hướng <strong>trên, dưới, trái, phải</strong> với một quân cờ gọi là 1 <strong>Khí</strong> (không tính đường chéo!).',
        'Một quân đứng giữa bàn cờ có <strong>4 khí</strong>, đứng ở cạnh bàn có <strong>3 khí</strong>, và đứng ở góc chỉ có <strong>2 khí</strong>.',
        'Khi đối phương đặt quân vào các khí của bạn, quân của bạn sẽ mất dần khí. Nếu mất hết khí (còn 0 khí), quân sẽ bị ăn!',
      ],
      task: 'Thực hành: Quân Trắng ở giữa đang có 4 khí (các chấm xanh lá). Hãy đặt quân Đen vào 1 trong 4 khí đó để siết chặt nó!',
      hintText: 'Click vào bất kỳ giao điểm nào có chấm xanh lá ngay sát quân Trắng.',
      initialStones: [{ x: 3, y: 3, color: WHITE }],
      highlightLibertiesOf: { x: 3, y: 3 },
      hintCoord: { x: 3, y: 2 },
      showLibertiesOnHover: true,
      validate(engine, x, y) {
        const dist = Math.abs(x - 3) + Math.abs(y - 3);
        if (dist === 1) {
          return {
            passed: true,
            message: 'Tuyệt vời! Quân Trắng giờ chỉ còn 3 khí. Bạn đã bắt đầu bao vây nó!',
          };
        }
        return {
          passed: false,
          retry: true,
          message: 'Quân đặt ở vị trí đó chưa chạm vào khí của quân Trắng. Hãy đặt sát cạnh (trên, dưới, trái hoặc phải)!',
        };
      },
    },

    {
      id: 'capture',
      stepLabel: 'Bài 3 / 7',
      title: 'Ăn quân & Trạng thái Atari',
      subtitle: 'Lấp nốt khí cuối cùng để bắt sống đối phương',
      boardSize: 7,
      explanation: [
        'Khi một quân (hoặc nhóm quân) chỉ còn duy nhất <strong>1 khí</strong>, trạng thái đó gọi là <strong>Atari</strong> (báo động đỏ!).',
        'Nếu đến lượt bạn và bạn lấp nốt khí cuối cùng đó, quân đối phương sẽ hết sạch khí và bị <strong>ăn (nhấc khỏi bàn cờ)</strong>.',
        'Trong game, bạn có thể bật tính năng <em>Cảnh báo Atari</em> để dễ dàng nhận diện các quân sắp bị ăn.',
      ],
      task: 'Thực hành: Quân Trắng ở giữa đang bị Atari (chỉ còn 1 khí duy nhất). Hãy ra đòn quyết định để ăn quân Trắng!',
      hintText: 'Đặt quân Đen ngay bên dưới quân Trắng (tọa độ D3) để lấp khí cuối cùng.',
      initialStones: [
        { x: 3, y: 3, color: WHITE },
        { x: 2, y: 3, color: BLACK },
        { x: 4, y: 3, color: BLACK },
        { x: 3, y: 2, color: BLACK },
      ],
      highlightLibertiesOf: { x: 3, y: 3 },
      hintCoord: { x: 3, y: 4 },
      validate(engine, x, y, res) {
        if (res && res.captured && res.captured.length > 0) {
          return {
            passed: true,
            message: 'BÙM! Bạn đã ăn gọn quân Trắng! Đó chính là nguyên tắc cốt lõi của Cờ Vây.',
          };
        }
        return {
          passed: false,
          retry: true,
          message: 'Chưa ăn được quân Trắng! Hãy đặt quân vào chấm xanh duy nhất còn lại của nó.',
        };
      },
    },

    {
      id: 'groups',
      stepLabel: 'Bài 4 / 7',
      title: 'Nhóm quân: Kết nối & Cứu nguy',
      subtitle: 'Đoàn kết tạo sức mạnh — nối quân để tăng khí',
      boardSize: 7,
      explanation: [
        'Các quân cùng màu đứng sát nhau theo chiều ngang/dọc sẽ hợp thành <strong>1 nhóm quân</strong> và <strong>dùng chung tất cả khí</strong>.',
        'Quân đứng <strong>chéo nhau</strong> KHÔNG được coi là nối liền — đối phương có thể cắt đôi chúng.',
        'Khi nhóm quân của bạn bị Atari (còn 1 khí), bạn có thể cứu nó bằng cách <strong>chạy ra vùng thoáng</strong> hoặc <strong>nối vào đồng đội</strong> để tăng thêm khí!',
      ],
      task: 'Thực hành: Nhóm 2 quân Đen ở giữa đang bị Trắng vây chỉ còn 1 khí! Hãy nối chúng với 2 quân Đen ở bên dưới để cứu sống cả nhóm.',
      hintText: 'Đặt quân Đen vào giao điểm giữa 2 nhóm Đen (tọa độ D3) để hợp nhất chúng thành một khối vững chắc.',
      initialStones: [
        // Threatened Black group (2 stones)
        { x: 3, y: 2, color: BLACK },
        { x: 3, y: 3, color: BLACK },
        // Friendly Black group below
        { x: 3, y: 5, color: BLACK },
        { x: 4, y: 5, color: BLACK },
        // Surrounding White stones leaving only (3,4) open
        { x: 3, y: 1, color: WHITE },
        { x: 2, y: 2, color: WHITE },
        { x: 4, y: 2, color: WHITE },
        { x: 2, y: 3, color: WHITE },
        { x: 4, y: 3, color: WHITE },
      ],
      highlightLibertiesOf: { x: 3, y: 3 },
      hintCoord: { x: 3, y: 4 },
      validate(engine, x, y) {
        if (x === 3 && y === 4) {
          const grp = engine.getGroup(3, 3);
          return {
            passed: true,
            message: `Xuất sắc! Nhóm quân Đen đã nối liền thành khối ${grp.stones.length} quân với ${grp.liberties.size} khí — hoàn toàn thoát hiểm!`,
          };
        }
        return {
          passed: false,
          retry: true,
          message: 'Hãy đặt quân vào giao điểm nối liền giữa nhóm Đen trên và nhóm Đen dưới (ô trống giữa chúng)!',
        };
      },
    },

    {
      id: 'suicide-ko',
      stepLabel: 'Bài 5 / 7',
      title: 'Luật Tự Sát & Luật Kiếp (Ko)',
      subtitle: 'Ngoại lệ ăn ngược cực hay trong Cờ Vây',
      boardSize: 7,
      explanation: [
        '<strong>Luật Tự Sát:</strong> Bạn không được phép đặt quân vào một ô bị vây kín mà không còn khí nào.',
        '<strong>Ngoại lệ vàng:</strong> Nếu nước đi đó <strong>ăn được quân đối phương</strong> ngay lập tức, bạn ĐƯỢC PHÉP đi vì khi quân đối phương biến mất, bạn sẽ có khí mới!',
        '<strong>Luật Kiếp (Ko):</strong> Nếu hai bên có thể ăn qua ăn lại đúng 1 quân mãi mãi, người vừa bị ăn phải đi chỗ khác ít nhất 1 nước trước khi được ăn lại.',
      ],
      task: 'Thực hành: Ô trống ở giữa (D4) đang bị quân Trắng vây kín 4 mặt. Tuy nhiên, quân Trắng phía trên chỉ còn 1 khí! Hãy đặt Đen vào D4 để ăn ngược nó!',
      hintText: 'Click thẳng vào giao điểm trống ở giữa 4 quân Trắng (tọa độ D4).',
      initialStones: [
        // 4 White stones surrounding (3,3)
        { x: 3, y: 2, color: WHITE },
        { x: 2, y: 3, color: WHITE },
        { x: 4, y: 3, color: WHITE },
        { x: 3, y: 4, color: WHITE },
        // Black stones surrounding top White (3,2) so its ONLY liberty is (3,3)
        { x: 2, y: 2, color: BLACK },
        { x: 4, y: 2, color: BLACK },
        { x: 3, y: 1, color: BLACK },
      ],
      hintCoord: { x: 3, y: 3 },
      targetMarkers: [{ x: 3, y: 3, text: '?', style: 'target' }],
      validate(engine, x, y, res) {
        if (x === 3 && y === 3 && res && res.captured && res.captured.length > 0) {
          return {
            passed: true,
            message: 'Chính xác! Trông giống tự sát nhưng bạn đã ăn được quân Trắng (và đây cũng chính là hình cờ Ko kinh điển — Trắng không được ăn lại ngay!).',
          };
        }
        return {
          passed: false,
          retry: true,
          message: 'Hãy thử đánh thẳng vào tâm điểm dấu "?" ở giữa 4 quân Trắng nhé!',
        };
      },
    },

    {
      id: 'two-eyes',
      stepLabel: 'Bài 6 / 7',
      title: 'Hai Mắt — Bí kíp Sống Bất Tử',
      subtitle: 'Tại sao có 2 Mắt thì không ai ăn nổi bạn?',
      boardSize: 7,
      explanation: [
        'Một khoảng trống bên trong nhóm quân gọi là <strong>1 Mắt (Eye)</strong>. Nếu chỉ có 1 mắt lớn, đối phương có thể từ từ thu hẹp rồi ăn sạch nhóm quân.',
        'Nhưng nếu nhóm quân có <strong>2 Mắt tách biệt</strong>, đối phương <strong>KHÔNG BAO GIỜ</strong> ăn được! Vì muốn ăn, họ phải lấp cả 2 mắt cùng lúc — nhưng đánh vào từng mắt riêng lẻ lại phạm <em>Luật Tự Sát</em>.',
        'Tạo 2 mắt để sống (hoặc phá mắt đối phương) là nghệ thuật đỉnh cao nhất trong Cờ Vây!',
      ],
      task: 'Thực hành: Đám quân Đen ở góc trên trái đang bị Trắng vây kín. Bên trong có 3 ô trống liền nhau. Hãy đặt 1 quân Đen chia đôi nó thành 2 Mắt riêng biệt!',
      hintText: 'Đặt quân Đen vào giao điểm chính giữa 3 ô trống trên cùng (tọa độ B7).',
      initialStones: [
        // Black shell at top-left enclosing (0,0), (1,0), (2,0)
        { x: 0, y: 1, color: BLACK },
        { x: 1, y: 1, color: BLACK },
        { x: 2, y: 1, color: BLACK },
        { x: 3, y: 1, color: BLACK },
        { x: 3, y: 0, color: BLACK },
        // White tightly surrounding Black outside
        { x: 0, y: 2, color: WHITE },
        { x: 1, y: 2, color: WHITE },
        { x: 2, y: 2, color: WHITE },
        { x: 3, y: 2, color: WHITE },
        { x: 4, y: 2, color: WHITE },
        { x: 4, y: 1, color: WHITE },
        { x: 4, y: 0, color: WHITE },
      ],
      hintCoord: { x: 1, y: 0 },
      validate(engine, x, y) {
        if (x === 1 && y === 0) {
          return {
            passed: true,
            message: 'Hoàn hảo! Bạn đã tạo ra 2 Mắt thật (ở góc A7 và C7). Quân Trắng giờ hoàn toàn bất lực — đám quân Đen đã bất tử!',
          };
        }
        return {
          passed: false,
          retry: true,
          message: 'Nếu đánh ở đó, bạn chỉ còn 1 mắt (hoặc bị mất mắt). Hãy đánh vào chính giữa 3 ô trống ở hàng trên cùng (B7)!',
        };
      },
    },

    {
      id: 'territory',
      stepLabel: 'Bài 7 / 7',
      title: 'Vây Đất, Komi & Cách Tính Điểm',
      subtitle: 'Chiến thắng bằng nghệ thuật chiếm lãnh thổ',
      boardSize: 7,
      explanation: [
        'Mục tiêu cuối cùng của Cờ Vây là <strong>chiếm nhiều Lãnh thổ (Đất) nhất</strong>. Ăn quân chỉ là công cụ để mở rộng hoặc bảo vệ đất.',
        '<strong>Tính điểm (Luật Trung Quốc):</strong> Tổng điểm = <em>Số quân còn sống trên bàn</em> + <em>Số giao điểm trống bạn vây kín</em>.',
        'Vì Đen đi trước có lợi thế, Trắng được cộng <strong>Komi (+6.5 điểm)</strong> (số lẻ .5 để không bao giờ hòa). Khi hết đất để vây, hai bên cùng bấm <strong>Bỏ lượt (Pass)</strong> để kết thúc và chốt điểm!',
      ],
      task: 'Thực hành: Bức tường Đen gần như đã bao trọn toàn bộ nửa phải bàn cờ, chỉ còn hở đúng 1 lỗ thủng ở giữa! Hãy bịt kín nó để chốt 21 ô lãnh thổ!',
      hintText: 'Đặt quân Đen vào lỗ hở duy nhất trên bức tường dọc (tọa độ D4).',
      initialStones: [
        // Black vertical wall on x=3 with gap at (3,3)
        { x: 3, y: 0, color: BLACK },
        { x: 3, y: 1, color: BLACK },
        { x: 3, y: 2, color: BLACK },
        { x: 3, y: 4, color: BLACK },
        { x: 3, y: 5, color: BLACK },
        { x: 3, y: 6, color: BLACK },
        // White wall on x=2
        { x: 2, y: 0, color: WHITE },
        { x: 2, y: 1, color: WHITE },
        { x: 2, y: 2, color: WHITE },
        { x: 2, y: 3, color: WHITE },
        { x: 2, y: 4, color: WHITE },
        { x: 2, y: 5, color: WHITE },
        { x: 2, y: 6, color: WHITE },
      ],
      hintCoord: { x: 3, y: 3 },
      showTerritoryOnPass: true,
      validate(engine, x, y) {
        if (x === 3 && y === 3) {
          return {
            passed: true,
            message: 'Chúc mừng tốt nghiệp! Bức tường đã khép kín — toàn bộ vùng sáng bên phải là lãnh thổ của Đen. Bạn đã sẵn sàng ra trận!',
          };
        }
        return {
          passed: false,
          retry: true,
          message: 'Vẫn còn lỗ hở trên bức tường Đen! Hãy bịt đúng vào giao điểm trống ở giữa hàng dọc (D4).',
        };
      },
    },
  ];

  global.GoTutorialLessons = LESSONS;
})(window);
