/* MacNotes morning quotes — bundled, no network.
   A mix of English and Vietnamese study motivation. The quote of the
   day is deterministic (same all day, even across restarts); the
   shuffle button picks a different random one. */
(function () {
  'use strict';
  var QUOTES = [
    { text: 'The expert in anything was once a beginner who refused to give up.', author: '' },
    { text: 'Small steps every day beat one giant leap once a month.', author: '' },
    { text: 'You do not have to be great to start, but you have to start to be great.', author: 'Zig Ziglar' },
    { text: 'Học một, biết mười — bắt đầu từ một trang hôm nay.', author: '' },
    { text: 'Discipline is choosing what you want most over what you want now.', author: 'Abraham Lincoln' },
    { text: 'It always seems impossible until it is done.', author: 'Nelson Mandela' },
    { text: 'Không có con đường tắt nào đến nơi đáng đến.', author: '' },
    { text: 'Whether you think you can or you think you cannot, you are right.', author: 'Henry Ford' },
    { text: 'A year from now you may wish you had started today.', author: 'Karen Lamb' },
    { text: 'Kiến tha lâu cũng đầy tổ.', author: 'Tục ngữ Việt Nam' },
    { text: 'The beautiful thing about learning is that nobody can take it away from you.', author: 'B.B. King' },
    { text: 'Motivation gets you going, but habit keeps you growing.', author: 'John C. Maxwell' },
    { text: 'Có công mài sắt, có ngày nên kim.', author: 'Tục ngữ Việt Nam' },
    { text: 'Do something today that your future self will thank you for.', author: '' },
    { text: 'Success is the sum of small efforts repeated day in and day out.', author: 'Robert Collier' },
    { text: 'Hôm nay cố hơn hôm qua một chút là đủ rồi.', author: '' },
    { text: 'The mind is not a vessel to be filled, but a fire to be kindled.', author: 'Plutarch' },
    { text: 'It is never too late to be what you might have been.', author: 'George Eliot' },
    { text: 'Đi một ngày đàng, học một sàng khôn.', author: 'Tục ngữ Việt Nam' },
    { text: 'Focus on progress, not perfection.', author: '' },
    { text: 'What we learn with pleasure we never forget.', author: 'Alfred Mercier' },
    { text: 'Chậm mà chắc còn hơn nhanh mà ẩu.', author: '' },
    { text: 'An investment in knowledge pays the best interest.', author: 'Benjamin Franklin' },
    { text: 'You are braver than you believe, stronger than you seem, and smarter than you think.', author: 'A.A. Milne' },
    { text: 'Mỗi ngày một trang, một năm thành một cuốn sách.', author: '' },
    { text: 'The only way to do great work is to love what you do.', author: 'Steve Jobs' },
    { text: 'Difficult roads often lead to beautiful destinations.', author: '' },
    { text: 'Thất bại là mẹ thành công.', author: 'Tục ngữ Việt Nam' },
    { text: 'Learning never exhausts the mind.', author: 'Leonardo da Vinci' },
    { text: 'One page at a time. One problem at a time. You have got this.', author: '' },
    { text: 'Nước chảy đá mòn — kiên trì thắng mọi thứ.', author: '' },
    { text: 'The future depends on what you do today.', author: 'Mahatma Gandhi' },
    { text: 'Mistakes are proof that you are trying.', author: '' },
    { text: 'Học, học nữa, học mãi.', author: 'V.I. Lenin' },
    { text: 'Dream big, start small, but most of all: start.', author: 'Simon Sinek' },
    { text: 'Good morning! Your notebooks missed you.', author: 'MacNotes' },
  ];

  function hash(str) {
    var h = 5381;
    for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return h;
  }

  /* Deterministic pick for a yyyy-mm-dd date key. */
  function quoteOfDay(dateKey) {
    var idx = hash(String(dateKey || '')) % QUOTES.length;
    return { index: idx, text: QUOTES[idx].text, author: QUOTES[idx].author };
  }

  /* Random quote different from `excludeIndex` (for the shuffle button). */
  function randomQuote(excludeIndex, rng) {
    var rand = typeof rng === 'function' ? rng : Math.random;
    var idx = Math.floor(rand() * QUOTES.length) % QUOTES.length;
    if (QUOTES.length > 1 && idx === excludeIndex) idx = (idx + 1) % QUOTES.length;
    return { index: idx, text: QUOTES[idx].text, author: QUOTES[idx].author };
  }

  var api = { QUOTES: QUOTES, quoteOfDay: quoteOfDay, randomQuote: randomQuote };
  if (typeof window !== 'undefined') window.MacNotesQuotes = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
