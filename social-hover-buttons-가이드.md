# 지점별 소셜 버튼 (호버 펼침) 적용 가이드

상단 네비에서 **지점 이름만 보이다가, 마우스를 올리면 인스타·페이스북·링크트리 아이콘이 옆으로 펼쳐지는** 기능입니다. 라이브러리 없이 순수 HTML + CSS만 사용하며, 어떤 사이트에든 복사해서 붙이면 동작합니다.

구성은 세 부분입니다: ① SVG 로고 정의 ② HTML 마크업 ③ CSS. 순서대로 붙여 넣으면 됩니다.

---

## ① SVG 로고 정의 (한 번만)

`<body>` 바로 다음에 한 번만 넣습니다. 화면에는 보이지 않고, 아이콘 원본을 등록해 두는 용도입니다. 같은 아이콘을 여러 번 써도 코드가 길어지지 않습니다.

```html
<svg width="0" height="0" style="position:absolute" aria-hidden="true">
  <symbol id="ic-instagram" viewBox="0 0 24 24">
    <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="none" stroke="currentColor" stroke-width="1.8"/>
    <circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.8"/>
    <circle cx="17.2" cy="6.8" r="1.25" fill="currentColor"/>
  </symbol>
  <symbol id="ic-facebook" viewBox="0 0 24 24">
    <path fill="currentColor" d="M13.5 21v-7.5h2.52l.38-3h-2.9V8.55c0-.87.24-1.46 1.49-1.46h1.59V4.41c-.28-.04-1.23-.12-2.32-.12-2.3 0-3.87 1.4-3.87 3.98V10.5H8.2v3h2.66V21h2.64z"/>
  </symbol>
  <symbol id="ic-linktree" viewBox="0 0 24 24">
    <path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M10.5 13.6a3.5 3.5 0 0 0 5 0l2.3-2.3a3.5 3.5 0 0 0-5-5l-1 1M13.5 10.4a3.5 3.5 0 0 0-5 0l-2.3 2.3a3.5 3.5 0 0 0 5 5l1-1"/>
  </symbol>
</svg>
```

`fill="currentColor"` / `stroke="currentColor"`로 되어 있어서, 아이콘 색은 CSS의 글자색(`color`)을 그대로 따라갑니다. 덕분에 평소엔 회갈색, 호버 시 브랜드 색으로 바꾸는 처리가 쉽습니다.

---

## ② HTML 마크업

네비에서 원하는 위치(예: 언어 버튼 옆)에 넣습니다. 지점 하나가 `.soc-group` 하나이고, 그 안에 **항상 보이는 이름(`.soc-b`)**과 **숨었다 펼쳐지는 아이콘 묶음(`.soc-icons`)**이 들어갑니다.

```html
<div class="socials">

  <div class="soc-group" tabindex="0">
    <span class="soc-b">홍대</span>
    <span class="soc-icons">
      <a class="ig" href="https://www.instagram.com/_uuhee_seongsu" target="_blank" rel="noopener" title="유유히 홍대 인스타그램" aria-label="유유히 홍대 인스타그램"><svg class="ic"><use href="#ic-instagram"/></svg></a>
      <a class="fb" href="https://www.instagram.com/_uuhee_seongsu" target="_blank" rel="noopener" title="유유히 홍대 페이스북" aria-label="유유히 홍대 페이스북"><svg class="ic"><use href="#ic-facebook"/></svg></a>
      <a class="lt" href="https://www.instagram.com/_uuhee_seongsu" target="_blank" rel="noopener" title="유유히 홍대 링크트리" aria-label="유유히 홍대 링크트리"><svg class="ic"><use href="#ic-linktree"/></svg></a>
    </span>
  </div>

  <div class="soc-group" tabindex="0">
    <span class="soc-b">성수</span>
    <span class="soc-icons">
      <a class="ig" href="https://www.instagram.com/_uuhee_seongsu" target="_blank" rel="noopener" title="유유히 성수 인스타그램" aria-label="유유히 성수 인스타그램"><svg class="ic"><use href="#ic-instagram"/></svg></a>
      <a class="fb" href="https://www.instagram.com/_uuhee_seongsu" target="_blank" rel="noopener" title="유유히 성수 페이스북" aria-label="유유히 성수 페이스북"><svg class="ic"><use href="#ic-facebook"/></svg></a>
      <a class="lt" href="https://www.instagram.com/_uuhee_seongsu" target="_blank" rel="noopener" title="유유히 성수 링크트리" aria-label="유유히 성수 링크트리"><svg class="ic"><use href="#ic-linktree"/></svg></a>
    </span>
  </div>

</div>
```

`tabindex="0"`은 키보드 사용자가 Tab으로 그룹에 포커스했을 때도 아이콘이 펼쳐지게 하기 위한 것입니다. `target="_blank" rel="noopener"`는 새 탭에서 안전하게 여는 표준 설정입니다.

---

## ③ CSS

색상은 `var(--ink)` 같은 변수 대신 실제 색으로 바꿔 적기 쉽게 정리했습니다. 본인 사이트 색에 맞게 두 색(`#7a7064` 회갈색, `#2e2a23` 진한 글자색)만 바꾸면 됩니다.

```css
.socials{display:flex;align-items:center;gap:14px}

.soc-group{
  display:flex;align-items:center;gap:0;
  padding-right:14px;border-right:1px solid #e6dccc;cursor:default;
}
.soc-group:last-child{border-right:0;padding-right:0}

/* 항상 보이는 지점 이름 */
.soc-b{font-size:11px;letter-spacing:.1em;color:#7a7064;font-weight:700;transition:color .15s ease}
.soc-group:hover .soc-b{color:#2e2a23}

/* 숨었다 펼쳐지는 아이콘 묶음 (핵심) */
.soc-icons{
  display:inline-flex;align-items:center;gap:7px;
  max-width:0;opacity:0;overflow:hidden;margin-left:0;
  transition:max-width .32s ease,opacity .25s ease,margin-left .32s ease;
}
.soc-group:hover .soc-icons,
.soc-group:focus-within .soc-icons{max-width:90px;opacity:1;margin-left:9px}

/* 아이콘 링크 */
.soc-group a{
  display:inline-flex;align-items:center;color:#7a7064;text-decoration:none;
  opacity:.85;transition:color .15s ease,opacity .15s ease,transform .15s ease;
}
.soc-group a:hover{opacity:1;transform:translateY(-1px)}
.soc-group a.ig:hover{color:#e1306c}   /* 인스타 핑크 */
.soc-group a.fb:hover{color:#1877f2}   /* 페북 블루 */
.soc-group a.lt:hover{color:#1ebe5d}   /* 링크트리 그린 */
.soc-group .ic{width:17px;height:17px;display:block}

/* 모바일에서는 숨김 (선택) */
@media(max-width:880px){.socials{display:none}}
```

---

## 작동 원리 (한 줄 요약)

펼침 애니메이션의 핵심은 `.soc-icons`입니다. 평소에는 `max-width:0; opacity:0; overflow:hidden`으로 **폭 0짜리 보이지 않는 칸**이고, 부모 `.soc-group`에 마우스가 올라오면(`:hover`) `max-width:90px; opacity:1`로 늘어나면서 아이콘이 옆으로 밀려 나옵니다. `transition`이 그 변화를 부드럽게 이어줍니다. `display:none`이 아니라 `max-width`를 쓰는 이유는, `display:none`은 애니메이션이 불가능하기 때문입니다.

---

## 커스터마이징

다른 사이트에 맞게 바꿀 부분만 정리하면 이렇습니다.

링크 주소는 각 `<a>`의 `href`만 실제 주소로 교체하면 됩니다(지금은 모두 샘플 주소). 지점을 늘리려면 `.soc-group` 블록을 통째로 복사해 이름과 링크만 바꾸면 되고, 줄이려면 블록을 삭제하면 됩니다. 한 지점에서 아이콘을 빼고 싶으면 해당 `<a>` 한 줄만 지웁니다.

펼쳐지는 폭이 잘리거나 남으면 `max-width:90px` 값을 조절합니다(아이콘 3개 기준 90px가 적당, 2개면 60px 정도). 펼침 속도는 `transition`의 `.32s`를, 아이콘 크기는 `.ic`의 `width/height`(17px)를 바꿉니다. 평소 색·호버 색은 위에 주석으로 표시한 색값을 바꾸면 됩니다.

호버가 없는 모바일/터치 환경을 위해 기본은 `@media(max-width:880px)`에서 숨기도록 했습니다. 모바일에서도 보이게 하려면 그 규칙을 지우고, 대신 "탭하면 펼쳐지는" 동작이 필요하면 JS로 클릭 시 `.open` 클래스를 토글하는 방식을 추가하면 됩니다.
