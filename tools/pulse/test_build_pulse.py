"""Offline checks for the Pulse builder's ranking: `python3 -m unittest tools/pulse/test_build_pulse.py`."""
import datetime as dt
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import build_pulse as b  # noqa: E402


def x(handle, title, hours, likes=100, key=None, story=None, links=None):
    at = b.NOW - dt.timedelta(hours=hours)
    it = b.item(title, f'https://x.com/{handle}/status/{abs(hash(title))}', f'𝕏 @{handle}', at, likes=likes, story=story, links=links)
    return it, key


def plain(source, title, url, hours=1):
    return b.item(title, url, source, b.NOW - dt.timedelta(hours=hours)), None


HEADS = ['Apple ships glasses', 'Banks adopt agents', 'Chip export rules tighten', 'Drone startup raises',
         'Europe fines platform', 'Fusion lab milestone', 'Gaming studio layoffs', 'Hospital pilots scribe',
         'Insurers price risk', 'Judges weigh copyright', 'Kernel patch lands', 'Lawmakers debate safety',
         'Memory prices climb', 'Nonprofit opens dataset', 'Orbital compute plan']


class Ranking(unittest.TestCase):
    def test_listed_voice_clears_the_bar_an_unlisted_one_does_not(self):
        self.assertTrue(b.x_qualifies(10, 1, 5))
        self.assertFalse(b.x_qualifies(10, 1, 1))
        self.assertTrue(b.x_qualifies(3000, 60, 1))

    def test_primary_source_outranks_a_reaction_with_the_same_likes(self):
        at = b.NOW - dt.timedelta(hours=3)
        lab = {'handle': 'AnthropicAI', 'likes': 1000, 'at': at}
        voice = {'handle': 'NeelNanda5', 'likes': 1000 * 5 / 3, 'at': at}
        self.assertGreater(b.x_score(lab, 2), b.x_score(voice, 2))

    def test_a_run_that_reached_few_sources_keeps_the_fresh_headlines_that_are_out(self):
        def one(n, hours):
            return plain('Hacker News', HEADS[n], f'https://example.com/{n}', hours)[0]
        old = [one(0, 3), one(1, 20), one(2, 60), one(3, 30)]
        page = b.carried([one(4, 1), one(1, 20)], old)
        self.assertEqual([i['title'] for i in page], [HEADS[4], HEADS[1], HEADS[0], HEADS[3]])
        full = [one(n, 1) for n in range(b.MAX_ITEMS)]
        self.assertEqual(b.carried(full, [plain('Hacker News', 'Something else entirely', 'https://example.com/x')[0]]), full)

    def test_a_link_loses_its_access_token_and_keeps_its_page(self):
        def link(url, **extra):
            return b.item('T', url, 'FT', b.NOW, **extra)
        self.assertEqual(link('https://www.ft.com/content/a-1?accessToken=zwAG%2Bx&sharetype=gift&token=9')['url'], 'https://www.ft.com/content/a-1')
        self.assertEqual(link('https://news.ycombinator.com/item?id=42&utm_source=x')['url'], 'https://news.ycombinator.com/item?id=42')
        self.assertEqual(link('https://papers.example/sol3/papers.cfm?abstract_id=51&rec=1#part')['url'], 'https://papers.example/sol3/papers.cfm?abstract_id=51#part')
        # What publishers' share links really look like (made-up values).
        for given in ('https://www.ft.com/content/a-1?syn-25a6b1a6=1',
                      'https://www.wsj.com/tech/ai/a-1?st=abc123&reflink=desktopwebshare_permalink',
                      'https://www.washingtonpost.com/health/a-1/?pwapi_token=eyJ.x.y&itid=gfta',
                      'https://www.bloomberg.com/news/a-1?accessToken=eyJ.x.y&utm_source=x&utm_campaign=giftArticle',
                      'https://www.nytimes.com/a-1.html?unlocked_article_code=1.x&smid=url-share',
                      'https://www.theatlantic.com/a-1/?gift=xyz&session_id=3'):
            self.assertEqual(link(given)['url'], given.split('?')[0])
        self.assertEqual(link('https://example.com/a', links=['https://e.com/p?unlocked_article_code=1'])['links'], ['https://e.com/p'])

    def test_same_story(self):
        self.assertTrue(b.same_story('Meta releases Muse Spark Open, an open-weight model',
                                     'Meta releases Muse Spark Open open-weight model today'))
        self.assertFalse(b.same_story('Anthropic update on independent evaluators', 'Anthropic raises at $1.5T'))

    def test_front_page_one_per_story_author_and_link(self):
        lanes = {
            'techmeme': [plain('Reuters', 'Meta releases Muse Spark Open open-weight model', 'https://r.example/a')],
            'x': [x('finkd', 'Muse weights out today', 5, story='Meta releases Muse Spark Open open-weight model', key='techmeme#0'),
                  x('AnthropicAI', 'Evaluators get access', 4, links=['https://www.anthropic.com/news/evals'], key='techmeme#1'),
                  x('AnthropicAI', 'A second post', 3, key='reddit:1')],
            'dev': [plain('Anthropic', 'An update on independent evaluators', 'https://www.anthropic.com/news/evals'),
                    plain('Claude Code releases', 'Claude Code 2.1 released', 'https://github.com/x')],
            'fresh': [],
        }
        page = b.front_page(lanes)
        sources = [i['source'] for i in page]
        self.assertEqual(sources[0], 'Reuters')
        self.assertNotIn('𝕏 @finkd', sources)  # same story as the headline
        self.assertEqual(sources.count('𝕏 @AnthropicAI'), 1)  # one post per author
        self.assertNotIn('Anthropic', sources)  # its article is the post's link
        self.assertIn('Claude Code releases', sources)

    def test_a_quiet_day_on_x_still_fills_the_page_from_other_lanes(self):
        lanes = {
            'techmeme': [plain('Wire', head, f'https://w.example/{n}') for n, head in enumerate(HEADS[:10])],
            'x': [x('AnthropicAI', 'One post', 2, key='reddit:1')],
            'hn': [plain('Hacker News', head, f'https://h.example/{n}') for n, head in enumerate(HEADS[10:])],
            'fresh': [],
        }
        page = b.front_page(lanes, limit=15)
        self.assertEqual(len(page), 15)
        self.assertEqual(len({i['url'] for i in page}), 15)

    def test_techmeme_files_each_post_under_its_own_story(self):
        story = lambda name, head, handle, post: (
            f'<A NAME="a{name}"></A> <DIV CLASS="itc1"><STRONG><A CLASS="ourh" HREF="https://e.example/{name}">{head}</A></STRONG>'
            f'<SPAN CLASS="drhed">X:</SPAN><A HREF="https://x.com/{handle}/status/{post}">@{handle}</A></DIV>')
        page = ('<DIV CLASS="clus">' + story('261018p9', 'Anthropic news', 'alice', 2111814781766397990) + '</DIV>'
                '<DIV ID="topcol2">sponsor <A HREF="https://x.com/ads/status/2111814781766397991">ad</A></DIV>'
                '<DIV ID="botcol1">' + story('261017p20', 'DeepSeek releases V4.1', 'deepseek_ai', 2111814781766397992) + '</DIV>')
        chunks = b.techmeme_items_html(page)
        self.assertEqual(len(chunks), 2)
        self.assertEqual(b.X_LINK.findall(chunks[0]), [('alice', '2111814781766397990')])
        self.assertEqual(b.X_LINK.findall(chunks[1]), [('deepseek_ai', '2111814781766397992')])

    def test_summary_keeps_whole_sentences_and_drops_links(self):
        text = b.summary('First sentence here. ' * 40 + ' https://t.co/abc', 120)
        self.assertTrue(text.endswith('.'))
        self.assertNotIn('http', text)


if __name__ == '__main__':
    unittest.main()
