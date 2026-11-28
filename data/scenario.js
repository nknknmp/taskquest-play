// シナリオ：地図・人・会話・関門は このファイルに書く。書き方は 使い方.txt。
// 今 入っているのは 仕組みを試すための 見本。自由に書き換えてよい。
window.SCENARIO = {
  // 地図の形を大きく変えたら この数字を1つ増やす（前のセーブは 場所だけ最初に戻る）
  version: 5,

  // 最初に立つ場所（x は左から、y は上から。0 から数える）
  start: { map: 'floor2', x: 4, y: 4, dir: 'down' },

  // 地図の 1文字が何の地面か。solid: true は通れない
  legend: {
    // mix: ときどき 別の絵にする（[絵の名前, 100マスに何マス]）
    '.': { img: 'grass', mix: [['grass_a', 8], ['grass_c', 8], ['grass_b', 3], ['grass_flower', 3]] },
    '=': { img: 'sidewalk' },
    '#': { img: 'road' },
    '-': { img: 'road_line' },
    'f': { img: 'floor_wood' },
    't': { img: 'sidewalk' },
    'm': { img: 'mat' },
    // 階段の 手すりの下（通れない床）
    'r': { img: 'floor_wood', solid: true },
    'w': { img: 'wall_top', solid: true },
    'W': { img: 'wall_bottom', solid: true },
    // 部屋の仕切り：細い線で つながって見える壁。edge の色を変えると 壁の色が変わる
    'x': { edge: { fill: '#cfc5ba', line: '#7a6e76' }, solid: true },
  },

  // 人の見た目。style は 'short' 'long' 'bald' 'bun' 'spiky'。色は 好きに変えられる
  // extra: 'glasses' 'hat' 'bandana' 'bow' 'beard' 'apron' 'belt'（extraColor で色）
  looks: {
    hero: { skin: '#fdeee6', hair: '#1c1a22', style: 'short', outfit: '#8fb8de', pants: '#4a5a8a' },
    npc_a: { skin: '#fbe3cf', hair: '#5a4060', style: 'long', outfit: '#b8a0c8', pants: '#a08a70' },
    npc_b: { skin: '#f3cfae', hair: '#6b4a2f', style: 'spiky', outfit: '#9ccf8f', pants: '#6a7a4a' },
  },

  maps: {
    // ---------- 主人公の家 1階（アメリカの家に よくある 中央ホールの形） ----------
    // 手前: 左=リビング／中央=玄関ホール／右=ダイニング　奥: 左=洗面所／中央=階段／右=キッチン
    floor1: {
      bgm: 'inside',
      tiles: [
        'xwwwwwwxwwwwwxwwwwwwx',
        'xWWWWWWxWWWWWxWWWWWWx',
        'xttttttxrfffrxttttttx',
        'xttttttxrfffrxttttttx',
        'xttttttfrfffrxttttttx',
        'xttttttffffffxttttttx',
        'xwwwwwwxfffffxwwffwwx',
        'xWWWWWWxfffffxWWffWWx',
        'xffffffxfffffxffffffx',
        'xffffffxfffffxffffffx',
        'xfffffffffffffffffffx',
        'xfffffffffffffffffffx',
        'xffffffxfffffxffffffx',
        'xffffffxfffffxffffffx',
        'xxxxxxxxxxmxxxxxxxxxx',
      ],
      // [絵の名前, x, y]（絵の左上のマス）
      objects: [
        ['stair_up', 8, 0],
        // 奥の左: 洗面所
        ['rug', 2, 3],
        ['washstand', 1, 0],
        ['towels', 3, 0],
        ['toilet', 5, 1],
        ['plant', 6, 1],
        // 奥の右: キッチン
        ['kitchen_run', 14, 0],
        // 手前の左: リビング
        ['bookshelf', 1, 6],
        ['fireplace', 3, 6],
        ['cabinet', 5, 6],
        ['rug_big', 2, 10],
        ['lowtable', 3, 10],
        ['sofa_set', 2, 12],
        ['lamp', 1, 11],
        // 手前の右: ダイニング と 玄関
        ['cabinet', 14, 6],
        ['dresser', 18, 7],
        ['dining_set', 15, 10],
        ['plant', 12, 12],
      ],
      // 踏むと 別の地図へ移る（下の赤いマット=外へ、階段=2階へ）
      warps: [
        { x: 10, y: 14, to: 'street', tx: 6, ty: 13, dir: 'down' },
        { x: 9, y: 2, to: 'floor2', tx: 10, ty: 5, dir: 'down' },
        { x: 10, y: 2, to: 'floor2', tx: 10, ty: 5, dir: 'down' },
        { x: 11, y: 2, to: 'floor2', tx: 10, ty: 5, dir: 'down' },
      ],
      // A ボタンで調べられる場所
      looks: [
        { x: 14, y: 2, text: ['冷蔵庫だ。'] },
        { x: 3, y: 8, w: 2, text: ['暖炉だ。火は ついていない。'] },
        { x: 1, y: 8, w: 2, text: ['本棚だ。'] },
      ],
      npcs: [
        { img: 'npc_a', x: 5, y: 12, dir: 'left', name: '住人A', talk: ['こんにちは。', '下の赤いマットから 外に出られるよ。'] },
      ],
    },

    // ---------- 主人公の家 2階 ----------
    // 手前: 左=主寝室／右=予備の部屋　奥: 左=自分の部屋／中央=階段／右=バスルーム
    floor2: {
      bgm: 'inside',
      tiles: [
        'xwwwwwwxwwwwwxwwwwwwx',
        'xWWWWWWxWWWWWxWWWWWWx',
        'xffffffxrfffrxttttttx',
        'xffffffxrfffrxttttttx',
        'xfffffffrfffrfttttttx',
        'xfffffffffffffttttttx',
        'xwwwwwwxfffffxwwwwwwx',
        'xWWWWWWxfffffxWWWWWWx',
        'xffffffxfffffxffffffx',
        'xffffffxfffffxffffffx',
        'xfffffffffffffffffffx',
        'xfffffffffffffffffffx',
        'xffffffxfffffxffffffx',
        'xffffffxfffffxffffffx',
        'xxxxxxxxxxxxxxxxxxxxx',
      ],
      objects: [
        ['stair_down', 8, 2],
        // 奥の左: 自分の部屋
        ['rug_big', 2, 3],
        ['bed', 1, 1],
        ['nightstand', 2, 1],
        ['desk', 3, 0],
        ['chair', 3, 2],
        ['bookshelf', 5, 0],
        // 奥の右: バスルーム
        ['towels', 14, 0],
        ['washstand', 16, 0],
        ['toilet', 19, 1],
        ['rug', 16, 3],
        ['bathtub', 18, 4],
        // 手前の左: 主寝室
        ['rug_big', 2, 10],
        ['cabinet', 1, 6],
        ['nightstand', 2, 8],
        ['bed_double', 3, 8],
        ['nightstand', 5, 8],
        ['dresser', 5, 12],
        ['plant', 1, 12],
        // 手前の右: 予備の部屋 と 廊下
        ['cabinet', 14, 6],
        ['desk', 16, 6],
        ['chair', 16, 8],
        ['nightstand', 18, 8],
        ['bed', 19, 8],
        ['bookshelf', 14, 11],
        ['plant', 19, 12],
        ['plant', 8, 12],
      ],
      warps: [
        { x: 9, y: 3, to: 'floor1', tx: 10, ty: 5, dir: 'down' },
        { x: 10, y: 3, to: 'floor1', tx: 10, ty: 5, dir: 'down' },
        { x: 11, y: 3, to: 'floor1', tx: 10, ty: 5, dir: 'down' },
      ],
      looks: [
        { x: 1, y: 2, h: 2, text: ['自分のベッドだ。'] },
        { x: 5, y: 2, w: 2, text: ['本棚だ。'] },
      ],
      npcs: [],
    },

    // ---------- 郊外の通り ----------
    street: {
      bgm: 'outside',
      tiles: [
        '..............................................',
        '..............................................',
        '..............................................',
        '..............................................',
        '..............................................',
        '..............................................',
        '..............................................',
        '..............................................',
        '..............................................',
        '..............................................',
        '..............................................',
        '..............................................',
        '..............................................',
        '..............................................',
        '..............................................',
        '==============================================',
        '==============================================',
        '##############################################',
        '##############################################',
        '----------------------------------------------',
        '##############################################',
        '==============================================',
        '==============================================',
        '..............................................',
        '..............................................',
        '..............................................',
      ],
      objects: [
        ['house_orange', 4, 2],
        ['house_blue', 15, 2],
        ['house_garage', 25, 1],
        ['mailbox', 11, 13],
        ['mailbox_red', 22, 13],
        ['trashbin', 13, 12],
        ['hoop', 24, 12],
        ['tree', 0, 8],
        ['tree', 41, 3],
        ['tree_wide', 40, 8],
        ['car_blue', 14, 18],
        ['car_red', 29, 16],
        ['hydrant', 20, 14],
        ['streetlamp', 9, 21],
        ['streetlamp', 27, 21],
        ['tree', 2, 21],
        ['tree', 18, 21],
      ],
      // 家のドアのマスだけが 出入り口（ポーチは歩ける）
      warps: [{ x: 6, y: 12, to: 'floor1', tx: 10, ty: 13, dir: 'up' }],
      looks: [
        { x: 11, y: 14, text: ['郵便受けだ。何も入っていない。'] },
      ],
      npcs: [
        {
          img: 'npc_b', x: 19, y: 15, dir: 'down', name: '住人B',
          talk: ['右の歩道は 今は通れないんだ。', 'タスクをクリアして ポイントをためてきなよ。'],
          // 関門が開いたあとは こちらのセリフになる
          after: [{ gate: 'east', talk: ['道が開いたね。おめでとう。'] }],
        },
      ],
      // ポイントの関門：開けるまで通れない。cost が 必要なポイント
      gates: [
        { id: 'east', x: 34, y: 15, w: 1, h: 2, cost: 3, img: 'trashbin', ask: ['ゴミ箱が 道をふさいでいる。'], done: ['道が開いた！'] },
        // 車道と芝生から回りこめないように、同じ列をふさぐ
        { id: 'east', x: 34, y: 0, w: 1, h: 15, cost: 3, mark: false, ask: ['この先は まだ進めない。'], done: ['道が開いた！'] },
        { id: 'east', x: 34, y: 17, w: 1, h: 9, cost: 3, mark: false, ask: ['この先は まだ進めない。'], done: ['道が開いた！'] },
      ],
    },
  },
};
