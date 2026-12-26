// Skrip biasa (bukan modul) supaya tetap jalan saat modul aplikasi gagal dimuat,
// misalnya pemuatan pertama tanpa internet.
(function () {
  function fail() {
    var box = document.querySelector('[data-boot]');
    if (!box) return;
    box.removeAttribute('data-boot');
    box.className = 'state state-error';
    box.setAttribute('role', 'alert');
    box.innerHTML = '<p class="state-title">Aplikasi gagal dimuat</p>' +
      '<p>Periksa koneksi internet, lalu coba lagi. Pemuatan pertama butuh internet untuk mengambil komponen Firebase.</p>' +
      '<button type="button" class="btn btn-primary">Coba lagi</button>';
    box.querySelector('button').addEventListener('click', function () { location.reload(); });
  }
  window.addEventListener('error', function (e) {
    if (e.target && e.target.tagName === 'SCRIPT') fail();
  }, true);
  setTimeout(fail, 20000);
})();
