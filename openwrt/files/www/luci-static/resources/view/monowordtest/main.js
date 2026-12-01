'use strict';
'require view';

/* LuCI view: shows the MonoWordTest page (plain static files) inside the LuCI layout. */
return view.extend({
	handleSaveApply: null,
	handleSave: null,
	handleReset: null,

	render: function () {
		return E('div', { 'class': 'cbi-map' }, [
			E('iframe', {
				'src': L.resource('monowordtest/index.html'),
				'title': 'MonoWordTest',
				// The game is served from the same origin as LuCI. Without "allow-same-origin" it runs in an opaque origin,
				// so nothing in it (an imported dictionary, a spreadsheet, a language file) can reach the LuCI session.
				// The price: settings and imported languages are not kept between visits.
				'sandbox': 'allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads',
				'referrerpolicy': 'no-referrer',
				'style': 'width:100%;height:80vh;min-height:520px;border:0;'
			})
		]);
	}
});
