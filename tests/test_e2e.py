"""End-to-end tests: real website + real Code.gs (emulated Google services), iPhone-sized browser.
Run:  node tests/server.js 8765 &   then   python3 -m pytest tests/test_e2e.py -q
"""
import json
import urllib.request
import urllib.parse
import pytest
from playwright.sync_api import sync_playwright, expect

BASE = 'http://localhost:8765'
PIN = '4821'
CAPS = {'S1200': '', 'S1300': '', 'S1400': '', 'S1500': '', 'S1600': '', 'S1700': '', 'S1800': ''}
GUESTS = [
    {'name': 'Hussain bhai & Yakuta ben', 'phone': '416 555 0101', 'type': 'couple'},
    {'name': 'Taher bhai family', 'phone': '647 555 0102', 'type': 'family', 'invited': 5},
    {'name': 'Ali family', 'phone': '905 555 0103', 'type': 'family', 'invited': 4},
]


def post(path, body):
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode(), method='POST')
    return json.loads(urllib.request.urlopen(req).read() or b'{}')


def reset(**kw):
    body = {'guests': GUESTS, 'settings': {'alertEmails': 'murtaza@example.com'}}
    body.update(kw)
    return post('/__reset', body)


def api(**req):
    return post('/__call', req)


def host_api(action, **kw):
    return post('/__call', dict(action=action, pin=PIN, **kw))


def dash():
    return host_api('dashboard')


def gbyname(name):
    return next(g for g in dash()['guests'] if g['name'] == name)


def slot(sid):
    return next(s for s in dash()['slots'] if s['id'] == sid)


@pytest.fixture(scope='session')
def browser():
    with sync_playwright() as p:
        b = p.chromium.launch()
        yield b
        b.close()


@pytest.fixture
def ctx(browser):
    c = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
                            permissions=['clipboard-read', 'clipboard-write'])
    c.route('https://fonts.googleapis.com/**', lambda r: r.abort())
    c.route('https://fonts.gstatic.com/**', lambda r: r.abort())
    c.route('https://wa.me/**', lambda r: r.fulfill(status=200, body='whatsapp'))
    yield c
    c.close()


@pytest.fixture
def page(ctx):
    pg = ctx.new_page()
    pg.errors = []
    pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    yield pg
    assert pg.errors == [], pg.errors


def no_sideways_scroll(pg):
    assert pg.evaluate('document.documentElement.scrollWidth') <= 391


def open_guest(pg, token):
    pg.goto(f'{BASE}/?i={token}')
    expect(pg.get_by_text('You are warmly invited to')).to_be_visible()


def login(pg):
    pg.goto(BASE + '/host.html')
    pg.fill('#pin', PIN)
    pg.click('button[type=submit]')
    expect(pg.get_by_role('tab', name='Roster')).to_be_visible()


# ───────────────────────────── guest flows ─────────────────────────────

def test_family_all_of_us(page):
    t = reset()
    open_guest(page, t['Taher bhai family']['token'])
    expect(page.locator('.welcome')).to_contain_text('Salam, Taher bhai family')
    expect(page.locator('.welcome')).to_contain_text('Imam Jaffer Us Sadiq (AS) Niyaz')
    expect(page.locator('.welcome')).to_contain_text('Saturday, January 2, 2027')
    expect(page.locator('.welcome')).to_contain_text('Murtaza & Shahr Bano Lokhandwala')
    expect(page.locator('.welcome')).to_contain_text('23 Hawkes Drive, Richmond Hill')
    labels = page.locator('.choice').all_inner_texts()
    assert labels == ['Yes, all of us will attend', 'Regretfully, none of us will be able to attend', 'Some of us will attend']
    assert 'people invited' not in page.content()
    no_sideways_scroll(page)
    page.get_by_role('radio', name='Yes, all of us will attend').click()
    page.get_by_role('button', name='Choose a time slot').click()
    expect(page.get_by_text('All 5 of you are coming')).to_be_visible()
    assert page.locator('.slot').count() == 7
    page.get_by_role('radio', name='12:00 – 1:00 PM').click()
    page.get_by_role('button', name='Confirm 12:00 – 1:00 PM').click()
    expect(page.get_by_text('You’re booked')).to_be_visible()
    expect(page.locator('.card').first).to_contain_text('12:00 – 1:00 PM')
    no_sideways_scroll(page)
    assert slot('S1200')['booked'] == 5
    page.reload()  # reopening the link shows the booking
    expect(page.get_by_text('You’re booked')).to_be_visible()


def test_family_some_of_us_dropdown(page):
    t = reset()
    open_guest(page, t['Taher bhai family']['token'])
    page.get_by_role('radio', name='Some of us will attend').click()
    sel = page.get_by_label('How many of you will attend?')
    assert sel.locator('option').all_inner_texts() == ['1 of 5', '2 of 5', '3 of 5', '4 of 5']
    sel.select_option('3')
    page.get_by_role('button', name='Choose a time slot').click()
    expect(page.get_by_text('3 of 5 coming')).to_be_visible()
    page.get_by_role('radio', name='2:00 – 3:00 PM').click()
    page.get_by_role('button', name='Confirm 2:00 – 3:00 PM').click()
    expect(page.get_by_text('3 of 5 coming')).to_be_visible()
    assert slot('S1400')['booked'] == 3


def test_couple_options_and_only_one(page):
    t = reset()
    open_guest(page, t['Hussain bhai & Yakuta ben']['token'])
    expect(page.locator('.card').first).to_contain_text('Hussain bhai & Yakuta ben')
    labels = page.locator('.choice').all_inner_texts()
    assert labels == ['Yes, both of us will attend', 'Only one of us will be able to attend', 'Regretfully, we won’t be able to attend']
    page.get_by_role('radio', name='Only one of us will be able to attend').click()
    assert page.get_by_label('How many of you will attend?').count() == 0, 'no dropdown for couples'
    page.get_by_role('button', name='Choose a time slot').click()
    page.get_by_role('radio', name='1:00 – 2:00 PM').click()
    page.get_by_role('button', name='Confirm 1:00 – 2:00 PM').click()
    expect(page.get_by_text('One of you is coming')).to_be_visible()
    assert slot('S1300')['booked'] == 1


def test_full_slot_cannot_be_picked_no_waitlist(page):
    t = reset(slots=[{'id': 'S1200', 'capacity': '6'}])
    api(action='respond', token=t['Taher bhai family']['token'], answer='all', slotId='S1200')  # 5 of 6
    open_guest(page, t['Hussain bhai & Yakuta ben']['token'])
    page.get_by_role('radio', name='Yes, both of us will attend').click()
    page.get_by_role('button', name='Choose a time slot').click()
    s = page.locator('.slot', has_text='12:00 – 1:00 PM')
    expect(s).to_be_disabled()
    expect(s).to_contain_text('Not enough space for 2')
    assert 'waitlist' not in page.content().lower()
    page.get_by_role('button', name='Back').click()
    page.get_by_role('radio', name='Only one of us will be able to attend').click()
    page.get_by_role('button', name='Choose a time slot').click()
    expect(page.locator('.slot', has_text='12:00 – 1:00 PM')).to_be_enabled()
    expect(page.locator('.slot', has_text='12:00 – 1:00 PM')).to_contain_text('1 spot left')
    page.locator('.slot', has_text='12:00 – 1:00 PM').click()
    page.get_by_role('button', name='Confirm 12:00 – 1:00 PM').click()
    expect(page.get_by_text('You’re booked')).to_be_visible()
    # now completely full for the third guest
    open_guest(page, t['Ali family']['token'])
    page.get_by_role('radio', name='Yes, all of us will attend').click()
    page.get_by_role('button', name='Choose a time slot').click()
    expect(page.locator('.slot', has_text='12:00 – 1:00 PM')).to_contain_text('Full')


def test_slot_fills_while_guest_is_choosing(page):
    t = reset(slots=[{'id': 'S1700', 'capacity': '5'}])
    open_guest(page, t['Ali family']['token'])
    page.get_by_role('radio', name='Yes, all of us will attend').click()
    page.get_by_role('button', name='Choose a time slot').click()
    page.get_by_role('radio', name='5:00 – 6:00 PM').click()
    api(action='respond', token=t['Taher bhai family']['token'], answer='all', slotId='S1700')  # someone else takes it
    page.get_by_role('button', name='Confirm 5:00 – 6:00 PM').click()
    expect(page.locator('#toast')).to_contain_text('just filled up')
    expect(page.locator('.slot', has_text='5:00 – 6:00 PM')).to_be_disabled()
    assert gbyname('Ali family')['status'] == 'not_invited'


def test_comment_reaches_host_by_email(page):
    t = reset()
    open_guest(page, t['Taher bhai family']['token'])
    page.get_by_role('radio', name='Yes, all of us will attend').click()
    page.get_by_role('button', name='Choose a time slot').click()
    page.get_by_role('radio', name='3:00 – 4:00 PM').click()
    page.get_by_label('Comment or special request (optional)').fill('The 12 PM slot is full – could we come at 12?')
    page.get_by_role('button', name='Confirm 3:00 – 4:00 PM').click()
    expect(page.get_by_text('Your note to the hosts')).to_be_visible()
    mails = post('/__mails', {})
    assert len(mails) == 1 and 'Comment from Taher bhai family' in mails[0]['subject']
    assert gbyname('Taher bhai family')['commentStatus'] == 'open'


def test_change_slot_then_regret_then_rebook(page):
    t = reset()
    tok = t['Taher bhai family']['token']
    api(action='respond', token=tok, answer='all', slotId='S1200')
    open_guest(page, tok)
    expect(page.get_by_text('You’re booked')).to_be_visible()
    page.get_by_role('button', name='Change time slot').click()
    expect(page.locator('.slot', has_text='12:00 – 1:00 PM')).to_contain_text('Your current slot')
    page.get_by_role('radio', name='4:00 – 5:00 PM').click()
    page.get_by_role('button', name='Confirm 4:00 – 5:00 PM').click()
    expect(page.locator('.card').first).to_contain_text('4:00 – 5:00 PM')
    assert slot('S1200')['booked'] == 0 and slot('S1600')['booked'] == 5
    assert post('/__mails', {}) == [], 'slot change does not email'
    # regret
    page.get_by_role('button', name='Change who’s coming').click()
    page.get_by_role('radio', name='Regretfully, none of us will be able to attend').click()
    page.get_by_role('button', name='Send my reply').click()
    expect(page.get_by_text('Thank you for letting us know')).to_be_visible()
    assert slot('S1600')['booked'] == 0
    mails = post('/__mails', {})
    assert len(mails) == 1 and mails[0]['subject'].startswith('Regret: Taher bhai family')
    # plans change again
    page.get_by_role('button', name='Change my answer').click()
    page.get_by_role('radio', name='Some of us will attend').click()
    page.get_by_label('How many of you will attend?').select_option('2')
    page.get_by_role('button', name='Choose a time slot').click()
    page.get_by_role('radio', name='6:00 – 7:00 PM').click()
    page.get_by_role('button', name='Confirm 6:00 – 7:00 PM').click()
    expect(page.get_by_text('2 of 5 coming')).to_be_visible()
    assert len(post('/__mails', {})) == 1


def test_locked_after_lock_date(page):
    t = reset(now='2027-01-02T09:00:00-05:00')
    tok = t['Taher bhai family']['token']
    post('/__now', {'now': '2027-01-01T12:00:00-05:00'})
    api(action='respond', token=tok, answer='all', slotId='S1500')
    post('/__now', {'now': '2027-01-02T09:00:00-05:00'})
    open_guest(page, tok)
    expect(page.get_by_text('Changes are now closed.')).to_be_visible()
    expect(page.get_by_text('3:00 – 4:00 PM')).to_be_visible()
    assert page.get_by_role('button', name='Change time slot').count() == 0
    assert page.locator('.choice').count() == 0


def test_bad_and_missing_links(page):
    reset()
    page.goto(BASE + '/?i=doesnotexist')
    expect(page.get_by_text('This link doesn’t look right')).to_be_visible()
    page.goto(BASE + '/')
    expect(page.get_by_text('Please open the personal link')).to_be_visible()


# ───────────────────────────── host flows ─────────────────────────────

def test_host_pin(page):
    reset()
    page.goto(BASE + '/host.html')
    page.fill('#pin', '1111')
    page.click('button[type=submit]')
    expect(page.get_by_role('alert')).to_contain_text('That PIN is not right')
    page.fill('#pin', PIN)
    page.click('button[type=submit]')
    expect(page.get_by_role('heading', level=1)).to_contain_text('0 people · 0 guests')
    page.reload()  # phone remembers the PIN
    expect(page.get_by_role('tab', name='Roster')).to_be_visible()
    page.get_by_role('button', name='Lock').click()
    expect(page.get_by_text('Host sign-in')).to_be_visible()
    page.reload()
    expect(page.get_by_text('Host sign-in')).to_be_visible()


def test_add_couple_guest_message_and_send(page):
    reset(guests=[])
    login(page)
    page.get_by_role('tab', name='Guests').click()
    page.get_by_role('button', name='+ Add guest').click()
    expect(page.locator('.stepper')).to_have_attribute('aria-disabled', 'true')
    expect(page.locator('.stepper output')).to_have_text('2')
    page.get_by_label('Guest name(s)').fill('Hussain bhai & Yakuta ben')
    bubble = page.locator('.bubble .text')
    expect(bubble).to_contain_text('Salam Hussain bhai & Yakuta ben.')
    expect(bubble).to_contain_text('We would like to invite you to Imam Jaffer Us Sadiq (AS) Niyaz on Saturday, January 2, 2027 from 12:00 PM – 7:00 PM.')
    expect(bubble).to_contain_text('Awaiting to welcome you.')
    expect(bubble).to_contain_text('Murtaza & Shahr Bano Lokhandwala')
    expect(bubble).to_contain_text('23 Hawkes Drive, Richmond Hill')
    expect(page.locator('.bubble img')).to_have_attribute('src', 'invite.png')
    page.get_by_label('WhatsApp number').fill('(416) 555-0101')
    no_sideways_scroll(page)
    page.get_by_role('button', name='Save guest').click()
    expect(page.get_by_text('is on the guest list')).to_be_visible()
    g = gbyname('Hussain bhai & Yakuta ben')
    assert g['type'] == 'couple' and g['invited'] == '2' and g['phone'] == '+1 4165550101'
    link = page.get_by_role('link', name='Send invite on WhatsApp')
    href = link.get_attribute('href')
    assert href.startswith('https://wa.me/14165550101?text=')
    text = urllib.parse.unquote(href.split('text=')[1])
    assert f"?i={g['token']}" in text and text.startswith('Salam Hussain bhai & Yakuta ben.')
    with page.context.expect_page():
        link.click()
    page.wait_for_timeout(400)
    assert gbyname('Hussain bhai & Yakuta ben')['status'] == 'invited'


def test_add_family_with_count_and_duplicate_number(page):
    reset()
    login(page)
    page.get_by_role('tab', name='Guests').click()
    page.get_by_role('button', name='+ Add guest').click()
    page.get_by_label('Guest name(s)').fill('Mustafa bhai family')
    page.get_by_role('button', name='Family', exact=True).click()
    expect(page.locator('.stepper output')).to_have_text('4')
    page.get_by_role('button', name='More people').click()
    page.get_by_role('button', name='More people').click()
    expect(page.locator('.stepper output')).to_have_text('6')
    assert page.get_by_label('Guest name(s)').input_value() == 'Mustafa bhai family', 'typed name kept after toggles'
    page.get_by_role('button', name='Save guest').click()
    expect(page.get_by_text('is on the guest list')).to_be_visible()
    assert gbyname('Mustafa bhai family')['invited'] == '6'
    expect(page.get_by_text('No WhatsApp number saved')).to_be_visible()
    # duplicate number is refused
    page.get_by_role('button', name='Add another').click()
    page.get_by_label('Guest name(s)').fill('Someone')
    page.get_by_label('WhatsApp number').fill('416-555-0101')
    page.get_by_role('button', name='Save guest').click()
    expect(page.locator('#toast')).to_contain_text('Already on the list as Hussain bhai & Yakuta ben')


VCF = """BEGIN:VCARD\r
VERSION:3.0\r
N:Rampurawala;Shabbir;;;\r
FN:Shabbir & Insiya Rampurawala\r
TEL;type=HOME;type=VOICE:905-555-0199\r
item1.TEL;type=CELL;type=VOICE;type=pref:(416) 555-0177\r
END:VCARD\r
BEGIN:VCARD\r
VERSION:3.0\r
N:Kapadia;Murtaza;;;\r
TEL;type=IPHONE:+1 647 555 0166\r
END:VCARD\r
BEGIN:VCARD\r
VERSION:3.0\r
FN:Hussain bhai\r
TEL;type=CELL:416 555 0101\r
END:VCARD\r
"""


def test_import_iphone_contacts_file(page, tmp_path):
    reset()
    login(page)
    page.get_by_role('tab', name='Guests').click()
    page.get_by_role('button', name='Import / paste').click()
    f = tmp_path / 'Niyaz.vcf'
    f.write_text(VCF)
    page.get_by_label('Contacts file (.vcf)').set_input_files(str(f))
    expect(page.get_by_text('Review before adding')).to_be_visible()
    cards = page.locator('.overlay .card')
    expect(cards).to_have_count(3)
    expect(cards.nth(0)).to_contain_text('Shabbir & Insiya Rampurawala')
    expect(cards.nth(0)).to_contain_text('+1 4165550177')  # mobile chosen over home
    expect(cards.nth(0)).to_contain_text('mobile (of 2)')
    expect(cards.nth(1)).to_contain_text('Murtaza Kapadia')  # name built from N:
    expect(cards.nth(2)).to_contain_text('Already on list')
    expect(cards.nth(2).locator('input[type=checkbox]')).to_be_disabled()
    cards.nth(1).get_by_role('button', name='Family').click()
    cards.nth(1).get_by_role('button', name='More').click()
    page.get_by_role('button', name='Add 2 guests').click()
    expect(page.locator('#toast')).to_contain_text('Added 2')
    d = {g['name']: g for g in dash()['guests']}
    assert d['Shabbir & Insiya Rampurawala']['invited'] == '2' and d['Shabbir & Insiya Rampurawala']['phone'] == '+1 4165550177'
    assert d['Murtaza Kapadia']['type'] == 'family' and d['Murtaza Kapadia']['invited'] == '5'
    expect(page.get_by_role('button', name='Not invited 5')).to_have_attribute('aria-pressed', 'true')


def test_paste_guest_list(page):
    reset(guests=[])
    login(page)
    page.get_by_role('tab', name='Guests').click()
    page.get_by_role('button', name='Import / paste').click()
    page.get_by_role('button', name='Paste guests').click()
    page.get_by_label('One guest per line: name, number').fill('Hussain bhai & Yakuta ben, 416 555 0101\nTaher bhai family - (647) 555-0102\n\nNo Number Person')
    page.get_by_role('button', name='Read list').click()
    expect(page.locator('.overlay .card')).to_have_count(3)
    page.get_by_role('button', name='Add 3 guests').click()
    expect(page.locator('#toast')).to_contain_text('Added 3')
    names = sorted(g['name'] for g in dash()['guests'])
    assert names == ['Hussain bhai & Yakuta ben', 'No Number Person', 'Taher bhai family']


def test_book_for_them_over_capacity(page):
    t = reset(slots=[{'id': 'S1200', 'capacity': '6'}])
    api(action='respond', token=t['Taher bhai family']['token'], answer='all', slotId='S1200')
    login(page)
    page.get_by_role('tab', name='Guests').click()
    card = page.locator('article', has_text='Ali family')
    expect(card).to_contain_text('Not invited yet')
    card.get_by_role('button', name='Book for them').click()
    page.get_by_label('How many are coming?').select_option('3')
    page.get_by_role('radio', name='12:00 – 1:00 PM').click()
    expect(page.get_by_text('This puts 12:00 – 1:00 PM at 8 of 6')).to_be_visible()
    page.get_by_role('button', name='Save – 12:00 – 1:00 PM').click()
    expect(page.get_by_text('Ali family is booked: 3 of 4 at 12:00 – 1:00 PM.')).to_be_visible()
    href = page.get_by_role('link', name='Send this on WhatsApp').get_attribute('href')
    msg = urllib.parse.unquote(href.split('text=')[1])
    assert 'we have noted 3 people' in msg and '12:00 – 1:00 PM' in msg
    page.get_by_role('button', name='Done', exact=True).click()
    page.get_by_role('tab', name='Roster').click()
    expect(page.locator('details.slotcard', has_text='12:00 – 1:00 PM').locator('.count')).to_contain_text('8 / 6 · over by 2')
    assert slot('S1200')['booked'] == 8


def test_host_marks_cant_attend_after_phone_call(page):
    t = reset()
    api(action='respond', token=t['Taher bhai family']['token'], answer='some', coming=4, slotId='S1500')
    login(page)
    details = page.locator('details.slotcard', has_text='3:00 – 4:00 PM')
    details.get_by_role('button', name='Edit').click()
    expect(page.locator('.overlay .topbar')).to_contain_text('currently 4 of 5 at 3:00 PM')
    page.get_by_role('button', name='Can’t attend').click()
    expect(page.get_by_text('frees 4 seats in the 3:00 – 4:00 PM slot')).to_be_visible()
    page.get_by_role('button', name='Mark as can’t attend').click()
    expect(page.get_by_text('is marked as can’t attend')).to_be_visible()
    href = page.get_by_role('link', name='Send this on WhatsApp').get_attribute('href')
    assert 'will not be able to attend' in urllib.parse.unquote(href)
    page.get_by_role('button', name='Done', exact=True).click()
    assert slot('S1500')['booked'] == 0
    assert post('/__mails', {}) == [], 'host changes do not email the host'
    page.get_by_role('tab', name='Guests').click()
    expect(page.locator('article', has_text='Taher bhai family')).to_contain_text('Can’t attend')


def test_guest_request_move_and_resolve(page):
    t = reset()
    api(action='respond', token=t['Taher bhai family']['token'], answer='all', slotId='S1500', comment='Could we come at 12? We have to leave by 2.')
    api(action='respond', token=t['Ali family']['token'], answer='all', slotId='S1700', comment='Arriving with an elderly parent')
    login(page)
    panel = page.locator('section', has_text='Guest requests')
    expect(panel).to_contain_text('Guest requests · 2 open')
    expect(panel).to_contain_text('Could we come at 12?')
    panel.locator('div.stack', has_text='Taher bhai family').get_by_role('button', name='Move / edit').click()
    expect(page.get_by_text('Their request:')).to_be_visible()
    page.get_by_role('radio', name='12:00 – 1:00 PM').click()
    page.get_by_role('button', name='Save – 12:00 – 1:00 PM').click()
    href = page.get_by_role('link', name='Send this on WhatsApp').get_attribute('href')
    assert 'as discussed, your time' in urllib.parse.unquote(href)
    page.get_by_role('button', name='Done', exact=True).click()
    expect(panel).to_contain_text('Guest requests · 1 open')
    g = gbyname('Taher bhai family')
    assert g['slotId'] == 'S1200' and g['movedByHost'] == 'yes' and g['commentStatus'] == 'done'
    expect(page.locator('details.slotcard', has_text='12:00 – 1:00 PM')).to_contain_text('moved by host')
    panel.get_by_role('button', name='Mark done').click()
    expect(page.locator('section', has_text='Guest requests')).to_have_count(0)


def test_evening_before_reminders(page):
    t = reset()
    api(action='respond', token=t['Taher bhai family']['token'], answer='all', slotId='S1400')
    api(action='respond', token=t['Hussain bhai & Yakuta ben']['token'], answer='all', slotId='S1200')
    login(page)
    expect(page.get_by_text('0 of 2 sent')).to_be_visible()
    page.get_by_role('button', name='Open').click()
    row = page.locator('.overlay .person', has_text='Taher bhai family')
    link = row.get_by_role('link', name='Send')
    msg = urllib.parse.unquote(link.get_attribute('href').split('text=')[1])
    assert msg.startswith('Salam Taher bhai family, a gentle reminder that we look forward to welcoming you tomorrow, Saturday, January 2, 2027, at 2:00 PM')
    assert f"?i={t['Taher bhai family']['token']}" in msg
    couple = urllib.parse.unquote(page.locator('.overlay .person', has_text='Hussain').get_by_role('link').get_attribute('href'))
    assert 'at 12:00 PM' in couple
    with page.context.expect_page():
        link.click()
    expect(page.locator('.overlay .topbar')).to_contain_text('1 of 2 sent')
    expect(row).to_contain_text('✓ Taher bhai family')


def test_copy_message_and_other_number(page):
    t = reset()
    login(page)
    page.get_by_role('tab', name='Guests').click()
    card = page.locator('article', has_text='Ali family')
    card.get_by_role('button', name='Copy message').click()
    expect(page.locator('#toast')).to_contain_text('Invitation copied')
    clip = page.evaluate('navigator.clipboard.readText()')
    assert clip.startswith('Salam Ali family.') and f"?i={t['Ali family']['token']}" in clip
    page.wait_for_timeout(300)
    assert gbyname('Ali family')['status'] == 'invited'
    page.once('dialog', lambda d: d.accept('+44 7700 900123'))
    with page.context.expect_page() as popup:
        page.locator('article', has_text='Taher bhai family').get_by_role('button', name='Other number').click()
    assert popup.value.url.startswith('https://wa.me/447700900123?text=Salam%20Taher%20bhai%20family')
    assert gbyname('Taher bhai family')['phone'] == '+1 6475550102', 'saved number unchanged'


def test_setup_capacity_default_and_overrides(page):
    t = reset()
    login(page)
    page.get_by_role('tab', name='Setup').click()
    expect(page.get_by_label('Default people per slot')).to_have_value('10')
    page.get_by_label('Default people per slot').fill('12')
    page.get_by_label('Max people 6:00 – 7:00 PM').fill('8')
    page.get_by_label('Email alerts for regrets & comments').fill('murtaza@example.com, shahrbano@example.com')
    page.get_by_label('Guests can change until').fill('2026-12-31')
    page.get_by_role('button', name='Save event').click()
    expect(page.locator('#toast')).to_contain_text('Event saved')
    expect(page.get_by_label('Max people 6:00 – 7:00 PM')).to_have_class('custom')
    s = dash()
    assert s['settings']['defaultCapacity'] == '12' and s['settings']['lockDate'] == '2026-12-31'
    caps = {x['id']: x['capacity'] for x in s['slots']}
    assert caps['S1200'] == 12 and caps['S1800'] == 8
    page.get_by_role('tab', name='Roster').click()
    expect(page.locator('details.slotcard', has_text='6:00 – 7:00 PM').locator('.count')).to_contain_text('0 / 8')
    # removing a booked slot is blocked
    api(action='respond', token=t['Ali family']['token'], answer='all', slotId='S1800')
    page.get_by_role('tab', name='Setup').click()
    page.get_by_label('End').fill('18:00')
    page.get_by_role('button', name='Save event').click()
    expect(page.locator('#toast')).to_contain_text('Ali family are booked in a slot that would disappear')


def test_edit_details_search_filter_remove(page):
    t = reset()
    api(action='respond', token=t['Hussain bhai & Yakuta ben']['token'], answer='none')
    login(page)
    page.get_by_role('tab', name='Guests').click()
    page.get_by_role('button', name='Can’t attend 1').click()
    expect(page.locator('article')).to_have_count(1)
    page.get_by_role('button', name='All 3').click()
    page.get_by_label('Search guests').fill('taher')
    expect(page.locator('article')).to_have_count(1)
    page.get_by_label('Search guests').fill('')
    card = page.locator('article', has_text='Ali family')
    card.get_by_role('button', name='Edit details').click()
    page.get_by_label('Guest name(s)').fill('Ali bhai family')
    page.get_by_role('button', name='Fewer people').click()
    page.get_by_role('button', name='Save changes').click()
    expect(page.locator('#toast')).to_contain_text('Saved')
    assert gbyname('Ali bhai family')['invited'] == '3'
    page.locator('article', has_text='Ali bhai family').get_by_role('button', name='Edit details').click()
    page.once('dialog', lambda d: d.accept())
    page.get_by_role('button', name='Remove from guest list').click()
    expect(page.locator('#toast')).to_contain_text('Guest removed')
    assert all(g['name'] != 'Ali bhai family' for g in dash()['guests'])


def test_clear_rsvp_and_download(page):
    t = reset()
    api(action='respond', token=t['Taher bhai family']['token'], answer='all', slotId='S1500')
    login(page)
    with page.expect_download() as dl:
        page.get_by_role('button', name='Download list').click()
    content = open(dl.value.path(), encoding='utf-8-sig').read()
    assert '"3:00 – 4:00 PM","Taher bhai family","5","5","family","+1 6475550102"' in content
    page.locator('details.slotcard', has_text='3:00 – 4:00 PM').get_by_role('button', name='Edit').click()
    page.once('dialog', lambda d: d.accept())
    page.get_by_role('button', name='Clear their RSVP (back to no reply)').click()
    expect(page.locator('#toast')).to_contain_text('RSVP cleared')
    assert gbyname('Taher bhai family')['status'] == 'not_invited'


def test_latest_updates_listed(page):
    t = reset()
    api(action='respond', token=t['Taher bhai family']['token'], answer='all', slotId='S1500')
    api(action='respond', token=t['Ali family']['token'], answer='none')
    login(page)
    page.get_by_text('Latest updates').click()
    items = page.locator('.updates li')
    expect(items.first).to_contain_text('Ali family can’t attend')
    expect(items.nth(1)).to_contain_text('Taher bhai family booked')


# ───────────────────── robustness: double taps, phones, refresh, picture ─────────────────────

def test_double_tap_save_guest_adds_once(page):
    reset(guests=[])
    login(page)
    page.get_by_role('tab', name='Guests').click()
    page.get_by_role('button', name='+ Add guest').click()
    page.get_by_label('Guest name(s)').fill('Double Tap Family')
    post('/__delay', {'ms': 800})  # slow network, like a weak mobile signal
    btn = page.get_by_role('button', name='Save guest')
    btn.click()
    btn.click(force=True)
    page.evaluate("() => { const f = document.getElementById('guestForm'); if (f) { f.requestSubmit(); f.requestSubmit(); } }")
    expect(page.get_by_text('is on the guest list')).to_be_visible()
    post('/__delay', {'ms': 0})
    assert [g['name'] for g in dash()['guests']] == ['Double Tap Family']


def test_buttons_locked_while_saving(page):
    t = reset()
    login(page)
    page.get_by_role('tab', name='Guests').click()
    post('/__delay', {'ms': 1200})
    page.locator('article', has_text='Ali family').get_by_role('button', name='Book for them').click()
    page.get_by_role('radio', name='12:00 – 1:00 PM').click()
    page.get_by_role('button', name='Save – 12:00 – 1:00 PM').click()
    assert page.evaluate("document.body.classList.contains('busy')")
    assert page.evaluate("getComputedStyle(document.querySelector('#overlay .btn.primary')).pointerEvents") == 'none'
    expect(page.get_by_text('Ali family is booked')).to_be_visible()
    assert not page.evaluate("document.body.classList.contains('busy')")
    post('/__delay', {'ms': 0})
    assert len([u for u in dash()['updates'] if u['action'] == 'booked']) == 1


def test_double_tap_import_and_move(page, tmp_path):
    t = reset()
    api(action='respond', token=t['Taher bhai family']['token'], answer='all', slotId='S1500', comment='earlier please')
    login(page)
    page.get_by_role('tab', name='Guests').click()
    page.get_by_role('button', name='Import / paste').click()
    page.get_by_role('button', name='Paste guests').click()
    page.get_by_label('One guest per line: name, number').fill('Guest One, 416 555 1111\nGuest Two, 416 555 2222')
    page.get_by_role('button', name='Read list').click()
    post('/__delay', {'ms': 700})
    page.get_by_role('button', name='Add 2 guests').dblclick()
    expect(page.locator('#toast')).to_contain_text('Added 2')
    assert len(dash()['guests']) == 5
    page.get_by_role('tab', name='Roster').click()
    page.locator('section', has_text='Guest requests').get_by_role('button', name='Move / edit').click()
    page.get_by_role('radio', name='12:00 – 1:00 PM').click()
    page.get_by_role('button', name='Save – 12:00 – 1:00 PM').dblclick()
    expect(page.get_by_text('Taher bhai family is booked')).to_be_visible()
    post('/__delay', {'ms': 0})
    assert len([u for u in dash()['updates'] if u['action'] == 'moved']) == 1


def test_guest_double_tap_confirm_books_once(page):
    t = reset()
    open_guest(page, t['Taher bhai family']['token'])
    page.get_by_role('radio', name='Yes, all of us will attend').click()
    page.get_by_role('button', name='Choose a time slot').click()
    page.get_by_role('radio', name='3:00 – 4:00 PM').click()
    page.get_by_label('Comment or special request (optional)').fill('Arriving with an elderly parent')
    post('/__delay', {'ms': 700})
    page.get_by_role('button', name='Confirm 3:00 – 4:00 PM').dblclick()
    expect(page.get_by_text('You’re booked')).to_be_visible()
    post('/__delay', {'ms': 0})
    assert slot('S1500')['booked'] == 5
    assert len(post('/__mails', {})) == 1


MIXED_VCF = """BEGIN:VCARD\r
VERSION:4.0\r
FN:Format One\r
TEL;VALUE=uri;TYPE=cell:tel:+1-647-712-0752\r
END:VCARD\r
BEGIN:VCARD\r
VERSION:3.0\r
FN:Format Two\r
TEL;type=CELL:(905) 712‑0753\r
END:VCARD\r
BEGIN:VCARD\r
VERSION:3.0\r
FN:Format Three\r
TEL;type=CELL:1 416 712 0754\r
END:VCARD\r
BEGIN:VCARD\r
VERSION:3.0\r
FN:Format Four\r
TEL;type=CELL:0044 7700 900123\r
END:VCARD\r
BEGIN:VCARD\r
VERSION:3.0\r
FN:Format Five\r
TEL;type=CELL:+1 647 712 0755\r
END:VCARD\r
"""


def test_imported_numbers_are_consistent(page, tmp_path):
    reset(guests=[])
    login(page)
    page.get_by_role('tab', name='Guests').click()
    page.get_by_role('button', name='Import / paste').click()
    f = tmp_path / 'Niyaz.vcf'
    f.write_text(MIXED_VCF, encoding='utf-8')
    page.get_by_label('Contacts file (.vcf)').set_input_files(str(f))
    cards = page.locator('.overlay .card')
    expect(cards).to_have_count(5)
    shown = [cards.nth(i).locator('.small.muted').inner_text() for i in range(5)]
    assert shown == ['+1 6477120752', '+1 9057120753', '+1 4167120754', '+44 7700900123', '+1 6477120755']
    page.get_by_role('button', name='Add 5 guests').click()
    expect(page.locator('#toast')).to_contain_text('Added 5')
    stored = sorted(g['phone'] for g in dash()['guests'])
    assert stored == sorted(['+1 6477120752', '+1 9057120753', '+1 4167120754', '+44 7700900123', '+1 6477120755'])
    # guest list shows the same format
    expect(page.locator('article', has_text='Format Two')).to_contain_text('+1 9057120753')
    # typed by hand in any style → same format
    page.get_by_role('button', name='+ Add guest').click()
    page.get_by_label('Guest name(s)').fill('Hand Typed')
    page.get_by_label('WhatsApp number').fill('647.712.0799')
    page.get_by_role('button', name='Save guest').click()
    expect(page.get_by_text('is on the guest list')).to_be_visible()
    assert gbyname('Hand Typed')['phone'] == '+1 6477120799'
    # the same contact imported again in another format is recognised
    page.get_by_role('button', name='Done', exact=True).click()
    page.get_by_role('button', name='Import / paste').click()
    page.get_by_role('button', name='Paste guests').click()
    page.get_by_label('One guest per line: name, number').fill('Someone Else, +1 (647) 712-0752\nformat one')
    page.get_by_role('button', name='Read list').click()
    expect(page.locator('.overlay .card').nth(0)).to_contain_text('Already on list')
    expect(page.locator('.overlay .card').nth(1)).to_contain_text('Already on list')


def test_host_pages_refresh_when_guests_reply(page):
    t = reset()
    login(page)
    expect(page.get_by_role('heading', level=1)).to_contain_text('0 people')
    expect(page.locator('#synctime')).to_contain_text('Updated')
    api(action='respond', token=t['Taher bhai family']['token'], answer='all', slotId='S1500', comment='Can we come earlier?')
    expect(page.get_by_role('heading', level=1)).to_contain_text('5 people · 1 guests', timeout=8000)
    expect(page.locator('#toast')).to_contain_text('new update', timeout=4000)
    expect(page.locator('section', has_text='Guest requests')).to_contain_text('Can we come earlier?')
    # manual refresh
    api(action='respond', token=t['Ali family']['token'], answer='none')
    page.get_by_role('button', name='Refresh').click()
    page.get_by_role('tab', name='Guests').click()
    expect(page.locator('article', has_text='Ali family')).to_contain_text('Can’t attend')
    # an open form is never wiped by a refresh
    page.get_by_role('button', name='+ Add guest').click()
    page.get_by_label('Guest name(s)').fill('Half typed')
    api(action='respond', token=t['Hussain bhai & Yakuta ben']['token'], answer='all', slotId='S1200')
    page.wait_for_timeout(3000)
    assert page.get_by_label('Guest name(s)').input_value() == 'Half typed'
    # Setup form is not reset by a refresh
    page.get_by_role('button', name='‹ Back').click()
    page.get_by_role('tab', name='Setup').click()
    page.get_by_label('Default people per slot').fill('15')
    page.wait_for_timeout(3000)
    assert page.get_by_label('Default people per slot').input_value() == '15'


def test_picture_setup_warning(page):
    reset()
    login(page)
    page.get_by_role('tab', name='Guests').click()
    expect(page.get_by_text('Invitation picture is not set up yet.')).to_be_visible()
    expect(page.get_by_role('note')).to_contain_text('https://YOUR-SITE/invite.png')
    expect(page.get_by_role('note')).to_contain_text(BASE + '/invite.png')
    post('/__og', {'url': BASE + '/invite.png'})
    page.reload()
    page.get_by_role('tab', name='Guests').click()
    page.wait_for_timeout(500)
    expect(page.get_by_text('Invitation picture is not set up yet.')).to_have_count(0)
    # the preview tags the WhatsApp crawler will read
    html = urllib.request.urlopen(BASE + '/?i=abc').read().decode()
    assert f'property="og:image" content="{BASE}/invite.png"' in html
    assert urllib.request.urlopen(BASE + '/invite.png').status == 200


def test_send_with_picture_uses_share_sheet(ctx):
    t = reset()
    ctx.add_init_script("""
      window.__shared = null;
      navigator.canShare = (d) => !!(d && d.files);
      navigator.share = (d) => { window.__shared = { files: d.files.map(f => [f.name, f.type, f.size]), text: d.text }; return Promise.resolve(); };
    """)
    page = ctx.new_page()
    login(page)
    page.get_by_role('tab', name='Guests').click()
    card = page.locator('article', has_text='Ali family')
    card.get_by_role('button', name='Send with picture (choose chat in WhatsApp)').click()
    page.wait_for_timeout(300)
    shared = page.evaluate('window.__shared')
    assert shared['files'][0][0] == 'Niyaz-invitation.png' and shared['files'][0][1] == 'image/png' and shared['files'][0][2] > 50000
    assert shared['text'].startswith('Salam Ali family.') and t['Ali family']['token'] in shared['text']
    page.wait_for_timeout(300)
    assert gbyname('Ali family')['status'] == 'invited'


def test_no_share_button_where_unsupported(page):
    reset()
    login(page)
    page.get_by_role('tab', name='Guests').click()
    page.wait_for_timeout(500)
    assert page.get_by_role('button', name='Send with picture (choose chat in WhatsApp)').count() == 0
