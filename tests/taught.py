"""What a learner has seen of C before a program that they must change.

Every fix step and task may use only what a lesson before it, or the words on its own page, has shown."""
import html
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
R = ROOT/'site'

F={k:re.compile(v) for k,v in {
 **{w:rf'\b{w}\b' for w in 'if else while for do break continue switch case default return goto struct union enum typedef static const unsigned signed long short char double float bool void sizeof NULL true false stdin EOF INT_MAX INT_MIN UINT_MAX size_t assert extern volatile restrict'.split()},
'&&':r'&&','||':r'\|\|','!x':r'![\w(]','!=':r'!=','==':r'==','<=':r'<=','>=':r'>=','++':r'\+\+','--':r'--','+=':r'\+=','-=':r'-=','*=':r'\*=','/=':r'/=','%=':r'%=','% op':r'[\w)] % [\w(]','?:':r'\?[^:;"\'\n]*:','&x':r'(?<![&\w)] )(?<!&)&\w','->':r'->','.member':r'(?<!["<\w])[a-z]\w*(?:\[\w+\])?\.(?!h>)[a-z]\w*\s*[=;,)\[+-]','cast':r'\((?:double|int|char|long long|unsigned|unsigned char|size_t)\s*\*?\) ?\w','do{':r'\bdo\s*\{','#define':r'#define','2D':r'\]\[','*p':r'(?:^|[=(,;{] ?|\n\s*)\*\w',
}.items()}

def un(raw):
    return html.unescape(re.sub(r'<[^>]+>', '', raw))


def feats(src):
    code=re.sub(r'//[^\n]*|/\*.*?\*/','',src,flags=re.S); strs=''.join(re.findall(r'"(?:\\.|[^"\\\n])*"',code)); bare=re.sub(r'"(?:\\.|[^"\\\n])*"','""',code); bare=re.sub(r"'(?:\\.|[^'\\])'","'c'",bare)
    own=set(re.findall(r'(?m)^(?:static |const |struct |enum |unsigned |long )*\w+ \**(\w+)\(',bare))
    # A variable with the address of a function is called by its own name
    own|=set(re.findall(r'\(\*(\w+)\)\s*\(',bare))
    s={k for k,r in F.items() if r.search(bare)}
    s|={m+'()' for m in re.findall(r'\b([a-z_]\w*)\s*\(',bare) if m not in own and m not in 'if while for switch return sizeof'.split()}
    s|={'fmt '+re.sub(r'\d+(?=[a-z])','N',m) for m in re.findall(r'%[-+0 #]*\d*(?:\.\d+)?(?:hh|h|ll|l|z)?[a-zA-Z\[]',strs)}|{'esc '+m for m in re.findall(r'\\[a-z0"\\]',strs)}
    # A header of the program itself in angle brackets is a fault to fix (Lesson 14.2), not a header of C.
    return s|{'<'+h+'>' for h in re.findall(r'#include <([^>]+)>',src) if '#file '+h+'\n' not in src}

def tpl(raw,pat): return [un(m) for m in re.findall(pat,raw,re.S)]


def words(raw):
    """What the words of a page show: each piece of code between them, also a bare name, sign or format."""
    s = set()
    for piece in tpl(raw, r'<code>(.*?)</code>'):
        s |= feats(piece) | feats('"' + piece + '"')
        if re.fullmatch(r'[a-z_]\w*', piece):
            s.add(piece + '()')
    return s


def seen(order):
    """What the lessons of these chapters show, for a page after the last of them, such as a project."""
    shown = set()
    for chapter in order:
        for path in (R/'chapters'/chapter).glob('lesson-*/index.html'):
            raw = path.read_text()
            given = tpl(raw, r'<textarea[^>]*data-code[^>]*>(.*?)</textarea>')
            intro = ''.join(re.findall(r'class="intro">(.*?)</div>', raw, re.S))
            explain = re.search(r'data-explain>(.*?)</div>\n<details', raw, re.S)
            blocks = tpl(explain[1], r'<(?:pre|code)[^>]*>(.*?)</(?:pre|code)>') if explain else []
            shown |= set().union(*map(feats, given + blocks)) | words(intro) | words(explain[1] if explain else '')
    return shown


def untaught(order):
    """(page, what) for each program that uses something new."""
    seen, found = set(), []
    for chapter in order:
        folder = R/'chapters'/chapter
        pages = sorted(folder.glob('lesson-*'), key=lambda path: int(path.name[7:])) + [folder/'task']
        for path in [path for path in pages if (path/'index.html').exists()]:
            raw = (path/'index.html').read_text()
            given = tpl(raw, r'<textarea[^>]*data-code[^>]*>(.*?)</textarea>')
            intro = ''.join(re.findall(r'class="intro">(.*?)</div>', raw, re.S))
            lesson = path.name != 'task'
            if lesson:
                shown = re.search(r'data-explain>(.*?)</div>\n<details', raw, re.S)
                blocks = tpl(shown[1], r'<(?:pre|code)[^>]*>(.*?)</(?:pre|code)>') if shown else []
                seen |= set().union(*map(feats, given + blocks)) | words(intro) | words(shown[1] if shown else '')
                given = tpl(raw, r'data-fix-source><code>(.*?)</code>')
            here = words(intro + ''.join(re.findall(r'<p data-fix-goal>.*?</p>', raw, re.S)))
            # An answer can have several parts, one for each place that changes
            answers = [part for template in re.findall(r'<template data-(?:answer|step-answer)[^>]*>(.*?)</template>', raw, re.S)
                       for part in tpl(template, r'<pre[^>]*>(.*?)</pre>')]
            own = {name + '()' for source in given + answers for name in re.findall(r'\b([a-z_]\w*)\([^()]*\) \{', source)}
            for source in given + answers:
                found += [(path.relative_to(R).as_posix(), what) for what in sorted(feats(source) - seen - here - own)]
    return found
