const FRAME_COLUMNS = 8;

// Original Microsoft Agent frames from Rover and Dolphin.
const characters = {
  rover: { name: '로버', width: 80, height: 80, first: 13, frames: 12 },
  kairu: { name: '카일', width: 124, height: 93, first: 19, frames: 16 },
};

// What the assistant says — formal Windows-dialog tone (~습니다/~십시오).
const LINES = {
  greet: [
    '환영합니다. 무엇을 도와 드릴까요?',
    '새로운 시작에 오신 것을 환영합니다.',
    '다시 오신 것을 환영합니다. 준비가 완료되었습니다.',
    '시스템이 정상적으로 시작되었습니다. 즐거운 시간 되십시오.',
    '안녕하세요. 오늘도 멋진 추억을 남겨 보시겠습니까?',
    '바탕화면과 광장이 모두 준비되어 있습니다.',
    '오늘 기분은 어떠십니까? 음악이나 픽토챗으로 시작해 보십시오.',
  ],
  morning: [
    '좋은 아침입니다. 오늘도 상쾌한 하루 되십시오.',
    '아침 공기가 맑습니다. 사진 한 장으로 하루를 시작해 보시겠습니까?',
    '상쾌한 오전입니다. 새로운 시작에서 오늘의 음악을 골라 보십시오.',
    '아침 햇살이 좋습니다. 방명록에 짧은 인사를 남겨 보시는 것은 어떻습니까?',
  ],
  afternoon: [
    '좋은 오후입니다. 잠시 추억을 둘러보시겠습니까?',
    '점심은 드셨습니까? 편안한 오후 되십시오.',
    '나른한 오후입니다. 픽토챗에서 귀여운 도트 그림을 그려 보십시오.',
    '오후의 여유를 즐기십시오. 광장 친구들이 기다리고 있습니다.',
  ],
  evening: [
    '좋은 저녁입니다. 오늘 하루도 수고 많으셨습니다.',
    '저녁 시간입니다. 음악과 함께 쉬어 가시는 것은 어떻습니까?',
    '해가 저물고 있습니다. 오늘 찍은 사진이 있다면 앨범에 올려 두십시오.',
    '하루를 마무리하는 시간입니다. 조용한 배경 화면으로 바꾸어 보시겠습니까?',
  ],
  night: [
    '늦은 시간입니다. 화면 밝기에 유의하십시오.',
    '밤이 깊었습니다. 너무 무리하지 마십시오.',
    '고요한 밤입니다. 잔잔한 음악을 틀어 두면 마음이 편안해집니다.',
    '아직 깨어 계십니까? 내일을 위해 잠시 눈을 쉬어 주십시오.',
  ],
  idle: [
    '작업 표시줄 단추를 클릭하면 창을 최소화하거나 복원할 수 있습니다.',
    '창의 제목 표시줄을 화면 위쪽으로 끌면 창이 최대화됩니다.',
    '바탕화면 아이콘을 두 번 클릭하면 프로그램이 실행됩니다.',
    '사진 파일을 화면으로 끌어다 놓으면 앨범에 추가됩니다.',
    'F 키를 누르면 사진을 넘겨 볼 수 있습니다.',
    'PageUp, PageDown 키로 새로운 시작과 바탕화면을 오갈 수 있습니다.',
    '작업 표시줄 오른쪽 끝 단추를 누르면 바탕화면을 볼 수 있습니다.',
    '광장의 친구를 클릭하면 그 친구가 가진 추억을 볼 수 있습니다.',
    '배경 화면을 바꾸어 기분을 전환해 보시겠습니까?',
    '방명록에 새 글이 있는지 확인해 보시겠습니까?',
    '오랫동안 사용하셨습니다. 잠시 쉬어 가시는 것은 어떻습니까?',
    '사진 뷰어에서 사진을 프로필 사진으로 지정할 수 있습니다.',
    'Esc 키를 누르면 맨 앞의 창이 닫힙니다.',
    '도움이 필요하시면 언제든지 저를 클릭하십시오.',
    '픽토챗에서 이모티콘 단추를 누르면 치이카와와 친구들 도트를 찍을 수 있습니다.',
    '픽토챗 그림판에서 Ctrl+Z 또는 UNDO 단추로 그림을 되돌릴 수 있습니다.',
    '픽토챗 왼쪽 도구 모음에서 펜 색상을 자유롭게 변경할 수 있습니다.',
    '픽토챗 비밀방은 4자리 비밀번호로 보호되며 미리보기도 숨겨집니다.',
    '광장에서 호루라기 단추를 누르면 모든 친구들이 한 줄로 모입니다.',
    '하단 스피커 단추를 클릭하면 효과음을 켜거나 끌 수 있습니다.',
    '저를 클릭하면 도우미를 로버와 카일 중에서 바꿀 수 있습니다.',
    '바탕화면 시계와 디데이 위젯은 실시간으로 업데이트됩니다.',
    '비눗방울이나 XMB 웨이브가 부담스러우면 배경 설정에서 끌 수 있습니다.',
  ],
  click: [
    '무엇을 도와 드릴까요?',
    '부르셨습니까?',
    '도움이 필요하시면 말씀하십시오.',
    '간지럽습니다!',
    '도우미를 바꾸려면 아래 목록에서 선택하십시오.',
    '저는 여기 있습니다. 언제든지 불러 주십시오.',
    '네, 듣고 있습니다. 어떤 기능을 찾으십니까?',
    '오늘도 시스템은 쾌적하게 동작하고 있습니다.',
    '혹시 픽토챗에 새 그림을 그리러 오셨습니까?',
    '자주 클릭해 주시니 기분이 좋습니다.',
  ],
  pick: [
    '안녕하십니까? 이제부터 제가 도와 드리겠습니다.',
    '도우미가 변경되었습니다. 잘 부탁드립니다.',
    '교대 완료했습니다. 무엇이든 맡겨 주십시오.',
    '반갑습니다. 언제든 필요할 때 불러 주십시오.',
  ],
  'music-on': [
    '음악을 재생합니다. 편안한 시간 되십시오.',
    '배경 음악이 시작되었습니다.',
    '음악과 함께하면 작업 능률이 향상됩니다.',
    '좋은 선곡입니다. 즐겁게 감상하십시오.',
  ],
  'music-off': [
    '음악을 중지했습니다.',
    '배경 음악이 꺼졌습니다. 다시 들으시려면 음악을 선택하십시오.',
    '조용한 환경으로 전환했습니다.',
  ],
  upload: [
    '사진 {n}장을 앨범에 추가했습니다.',
    '새 추억 {n}개가 안전하게 저장되었습니다.',
    '업로드가 완료되었습니다.',
    '소중한 사진 {n}장을 잘 보관했습니다.',
  ],
  'upload-fail': [
    '사진을 추가하지 못했습니다. 다시 시도하십시오.',
    '일부 파일을 업로드할 수 없습니다. 파일 형식을 확인하십시오.',
  ],
  guest: [
    '방명록에 글이 등록되었습니다. 감사합니다.',
    '소중한 글을 남겨 주셔서 감사합니다.',
    '방명록에 따뜻한 발자취가 남았습니다.',
  ],
  desk: [
    '바탕화면으로 이동했습니다.',
    '바탕화면을 표시합니다.',
    '바탕화면입니다. 원하는 아이콘을 선택하십시오.',
  ],
  start: [
    '새로운 시작으로 돌아왔습니다.',
    '메뉴를 선택하십시오.',
    '새로운 시작 화면입니다. 좌우로 넘겨 보십시오.',
  ],
  photos: [
    '사진 앨범을 여는 중입니다...',
    '사진을 두 번 클릭하면 크게 넘겨 볼 수 있습니다.',
    '추억이 담긴 사진들을 둘러보십시오.',
  ],
  guestbook: [
    '방명록을 표시합니다.',
    '이름과 내용을 입력한 후 [확인]을 클릭하십시오.',
    '방문 기념으로 한마디 남겨 보시겠습니까?',
  ],
  profile: [
    '프로필을 표시합니다.',
    '사진을 클릭하면 프로필 사진을 변경할 수 있습니다.',
    '프로필 정보를 확인하고 꾸밀 수 있습니다.',
  ],
  backgrounds: [
    '원하시는 배경 화면을 선택하십시오.',
    '배경 화면과 효과를 설정할 수 있습니다.',
    '비눗방울과 웨이브 효과도 이곳에서 조절할 수 있습니다.',
  ],
  wall: [
    '배경 화면이 변경되었습니다.',
    '새 배경 화면이 적용되었습니다. 마음에 드십니까?',
    '분위기가 한결 산뜻해졌습니다.',
  ],
  plaza: [
    '광장에 오신 것을 환영합니다. 친구들을 클릭해 보십시오.',
    '빨랫줄의 사진을 클릭하면 크게 볼 수 있습니다.',
    '아래 호루라기 단추를 누르면 Mii 친구들이 모두 모여듭니다.',
  ],
  flip: [
    '마우스를 좌우로 끌어서 사진을 넘기십시오.',
    '위아래로 끌면 사진 간격을 조절할 수 있습니다.',
    '사진을 클릭하면 상세 정보와 댓글을 볼 수 있습니다.',
  ],
  delete: [
    '사진이 삭제되었습니다.',
    '선택한 항목을 삭제했습니다.',
  ],
  peek: [
    '모든 창을 최소화했습니다.',
    '바탕화면을 표시합니다. 다시 누르면 창이 복원됩니다.',
  ],
};
const lastLine = {};
function pickLine(kind, vars = {}) {
  const list = LINES[kind]; if (!list) return '';
  let i = Math.floor(Math.random() * list.length);
  if (list.length > 1 && i === lastLine[kind]) i = (i + 1) % list.length;
  lastLine[kind] = i;
  return list[i].replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
}

export function createAssistant({ root, button, canvas, options, picker, initial, onSelect }) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return { react() {}, say() {} };

  const balloon = document.createElement('div');
  balloon.className = 'buddy-balloon'; balloon.hidden = true; balloon.setAttribute('role', 'status');
  root.prepend(balloon);
  let hideTimer = 0, lastSaid = 0, pendingSay = null, balloonAction = null;
  function hideBalloon() {
    clearTimeout(hideTimer);
    balloon.hidden = true;
    balloonAction = null;
  }
  // opts: { onClick, actionHint, duration } — onClick turns the balloon into a clickable notification.
  function say(text, opts = {}) {
    if (!text) return;
    if (root.hidden) { pendingSay = { text, opts }; return; }
    if (!options.hidden) showOptions(false);
    clearTimeout(hideTimer);
    const action = typeof opts.onClick === 'function' ? opts.onClick : null;
    balloonAction = action;
    balloon.classList.toggle('is-action', !!action);
    if (action) {
      const main = document.createElement('span');
      main.className = 'buddy-balloon-text';
      main.textContent = text;
      balloon.replaceChildren(main);
      if (opts.actionHint) {
        const hint = document.createElement('span');
        hint.className = 'buddy-balloon-hint';
        hint.textContent = opts.actionHint;
        balloon.append(hint);
      }
      balloon.setAttribute('role', 'button');
      balloon.tabIndex = 0;
    } else {
      balloon.textContent = text;
      balloon.setAttribute('role', 'status');
      balloon.removeAttribute('tabindex');
    }
    balloon.hidden = false; balloon.classList.remove('pop'); void balloon.offsetWidth; balloon.classList.add('pop');
    lastSaid = Date.now();
    hideTimer = setTimeout(hideBalloon, opts.duration || (3200 + text.length * 70));
  }
  function activateBalloon() {
    const action = balloonAction;
    hideBalloon();
    if (action) action();
  }
  balloon.addEventListener('click', activateBalloon);
  balloon.addEventListener('keydown', e => {
    if (!balloonAction || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault(); e.stopPropagation();
    activateBalloon();
  });
  // occasional tips when things are quiet
  setInterval(() => {
    if (document.hidden || !options.hidden || Date.now() - lastSaid < 40000) return;
    if (Math.random() < .6) react('idle');
  }, 15000);

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let selected = '';
  let pending = 0;
  let clip;
  let sheet;
  let animation = 0;

  function draw(frame = 0) {
    if (!sheet) return;
    const { width, height } = clip;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(sheet, (frame % FRAME_COLUMNS) * width, Math.floor(frame / FRAME_COLUMNS) * height,
      width, height, 0, 0, width, height);
  }

  function react(kind, vars) {
    if (kind) say(pickLine(kind, vars));
    if (!sheet || document.hidden || motion.matches) return;
    cancelAnimationFrame(animation);
    const start = performance.now();
    draw(clip.first);
    function animate(now) {
      const offset = Math.floor((now - start) / 100);
      if (offset >= clip.frames) {
        draw();
        return;
      }
      draw(clip.first + offset);
      animation = requestAnimationFrame(animate);
    }
    animation = requestAnimationFrame(animate);
  }

  function showOptions(open) {
    options.hidden = !open;
    if (open) hideBalloon();
    button.setAttribute('aria-expanded', String(open));
  }

  async function select(id) {
    const request = ++pending;
    const image = new Image();
    image.src = 'img/buddy/' + id + '.webp';
    try { await image.decode(); }
    catch {
      if (selected && request === pending) picker.value = selected;
      return false;
    }
    if (request !== pending) return false;

    cancelAnimationFrame(animation);
    clip = characters[id];
    sheet = image;
    selected = id;
    picker.value = id;
    canvas.width = clip.width;
    canvas.height = clip.height;
    button.setAttribute('aria-label', clip.name + ' 바꾸기');
    button.title = clip.name;
    draw();
    root.hidden = false;
    if (pendingSay) { const queued = pendingSay; pendingSay = null; say(queued.text, queued.opts); }
    return true;
  }

  button.addEventListener('click', () => {
    const open = options.hidden;
    showOptions(open);
    react(open ? null : 'click');
    if (open) say('');
  });
  picker.addEventListener('change', async () => {
    const value = picker.value;
    if (await select(value)) {
      onSelect(value);
      showOptions(false);
      react('pick');
      button.focus({ preventScroll: true });
    }
  });
  document.addEventListener('pointerdown', e => {
    if (!root.contains(e.target) && !options.hidden) showOptions(false);
  });
  root.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !options.hidden) {
      e.stopPropagation();
      showOptions(false);
      button.focus({ preventScroll: true });
    } else if ((e.key === ' ' || e.key === 'Enter') && e.target === button) {
      e.stopPropagation();
    }
  });

  select(Object.hasOwn(characters, initial) ? initial : 'rover').then(() => {
    const h = new Date().getHours();
    const tod = h >= 5 && h < 11 ? 'morning' : h < 17 ? 'afternoon' : h < 22 ? 'evening' : 'night';
    setTimeout(() => {
      if (lastSaid) return; // an early alert (e.g. PictoChat) already spoke — don't overwrite it
      react(Math.random() < .5 ? 'greet' : tod);
    }, 2600);
  });
  return { react, say };
}
