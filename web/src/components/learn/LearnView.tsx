"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { isLessonSlug, LESSONS, type LessonSlug } from "@/content/learn";

const STORAGE_KEY = "dso576-learn-completed-v2";

interface CodeCellProps {
  title: string;
  code: string;
  output: string;
  before?: string;
  answer?: string;
}

/** A fixed course example that behaves like a small notebook cell. The code is
 * intentionally not editable: the button checks the exact example students
 * were asked to trace, while the VS Code bridge shows where experimentation
 * belongs. */
export function CodeCell({ title, code, output, before, answer }: CodeCellProps) {
  const [ran, setRan] = useState(false);
  const [copied, setCopied] = useState(false);

  const copyForVsCode = async () => {
    try {
      await navigator.clipboard.writeText(`# %%\n${code}\n`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* The code remains selectable if clipboard access is unavailable. */
    }
  };

  return (
    <section className="learn-code-cell" aria-label={title}>
      <div className="learn-code-head">
        <div>
          <span className="learn-code-language">Python</span>
          <h3>{title}</h3>
        </div>
        <button type="button" className="learn-run" onClick={() => setRan(true)}>
          {ran ? "Run again" : "Run code"}
        </button>
      </div>
      {before && (
        <p className="learn-before">
          <strong>Before you run:</strong> {before}
        </p>
      )}
      <pre className="learn-code">
        <code>{code}</code>
      </pre>
      {ran ? (
        <>
          <div className="learn-output" aria-live="polite">
            <div className="learn-output-label">Output</div>
            <pre>
              <code>{output}</code>
            </pre>
          </div>
          {answer && (
            <div className="learn-answer">
              <div className="learn-answer-label">Expected answer</div>
              <p>{answer}</p>
            </div>
          )}
        </>
      ) : (
        <div className="learn-output-placeholder" aria-live="polite">
          Predict the answer first, then run the cell to check yourself.
        </div>
      )}
      <details className="learn-vscode">
        <summary>Try this in VS Code using the course virtual environment</summary>
        <div className="learn-vscode-body">
          <p className="learn-vscode-meaning">
            <strong>If VS Code asks you to “Select Interpreter”:</strong> it is asking which
            Python interpreter should execute your code. Select the interpreter inside the
            course virtual environment. You do not need to reopen the setup folder or run setup
            again.
          </p>
          <ol>
            <li>
              Open the <code>01-onboard</code> folder in VS Code.
            </li>
            <li>
              Create <code>scratch.py</code>, then paste this as a cell.
            </li>
            <li>
              Click <strong>Run Cell</strong> above <code># %%</code>, or press{" "}
              <kbd>Ctrl</kbd> + <kbd>Enter</kbd>.
            </li>
            <li>
              If the menu appears, choose the option whose path contains{" "}
              <code>dso576/00-setup/.venv</code>. That path is the Python interpreter in the
              virtual environment created during setup. If no menu appears, VS Code already
              selected it.
            </li>
          </ol>
          <div className="learn-vscode-paths" aria-label="Example interpreter paths">
            <span>Mac: </span>
            <code>~/dso576/00-setup/.venv/bin/python</code>
            <span>Windows: </span>
            <code>...\dso576\00-setup\.venv\Scripts\python.exe</code>
          </div>
          <button type="button" className="btn" onClick={() => void copyForVsCode()}>
            {copied ? "Copied with # %%" : "Copy cell for VS Code"}
          </button>
        </div>
      </details>
    </section>
  );
}

function RevealResult({ expression, answer }: { expression: string; answer: string }) {
  const [revealed, setRevealed] = useState(false);

  return (
    <span className="learn-reveal-result" aria-live="polite">
      <span aria-hidden="true">→</span>
      {revealed ? (
        <code>{answer}</code>
      ) : (
        <button
          type="button"
          className="learn-reveal-button"
          aria-label={`Show answer for ${expression}`}
          onClick={() => setRevealed(true)}
        >
          Show answer
        </button>
      )}
    </span>
  );
}

function LessonHeader({ index, summary, goal }: { index: number; summary: string; goal: string }) {
  const lesson = LESSONS[index];
  return (
    <header className="learn-lesson-head">
      <p className="learn-eyebrow">
        Module 1 · Page {index + 1} of {LESSONS.length} · {lesson.minutes}
      </p>
      <h1>
        <span>{lesson.number}</span> {lesson.title}
      </h1>
      <p className="learn-lede">{summary}</p>
      <div className="learn-goal">
        <strong>On this page</strong>
        <span>{goal}</span>
      </div>
    </header>
  );
}

function ValuesLesson() {
  return (
    <>
      <LessonHeader
        index={0}
        summary="Every Python value has a type."
        goal="Identify an integer, float, string, and Boolean value."
      />

      <section className="learn-section" aria-labelledby="values-plain-title">
        <div>
          <h2 id="values-plain-title">The plain-English idea</h2>
          <p>
            A <strong>value</strong> is the answer Python produced. A <strong>type</strong> tells
            Python what kind of answer it is and which operations are allowed.
          </p>
        </div>
      </section>

      <section className="learn-section" aria-labelledby="core-types-title">
        <div>
          <h2 id="core-types-title">Four core Python types</h2>
          <div className="learn-table-wrap learn-core-types-wrap">
            <table className="learn-table learn-core-types-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Precise name</th>
                  <th>Examples</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><code>str</code></td>
                  <td>string</td>
                  <td><code>&quot;hello&quot;</code> or <code>&apos;hello&apos;</code></td>
                </tr>
                <tr>
                  <td><code>int</code></td>
                  <td>integer</td>
                  <td><code>7</code></td>
                </tr>
                <tr>
                  <td><code>float</code></td>
                  <td>float</td>
                  <td><code>4.0</code></td>
                </tr>
                <tr>
                  <td><code>bool</code></td>
                  <td>Boolean</td>
                  <td><code>True</code> or <code>False</code></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="learn-section" aria-labelledby="values-table-title">
        <div>
          <h2 id="values-table-title">Reduce an expression: complete table</h2>
          <div className="learn-table-wrap">
            <table className="learn-table learn-expression-table">
              <thead>
                <tr>
                  <th>Form</th>
                  <th>Example → result</th>
                  <th>Result type</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>arithmetic</td>
                  <td>
                    <div className="learn-expression-line">
                      <code>3 + 4</code>
                      <RevealResult expression="3 + 4" answer="7" />
                    </div>
                  </td>
                  <td><code>int</code></td>
                </tr>
                <tr>
                  <td>division</td>
                  <td>
                    <div className="learn-expression-line">
                      <code>9 / 2</code>
                      <RevealResult expression="9 / 2" answer="4.5" />
                    </div>
                    <div className="learn-expression-line">
                      <code>8 / 2</code>
                      <RevealResult expression="8 / 2" answer="4.0" />
                    </div>
                  </td>
                  <td><code>float</code></td>
                </tr>
                <tr>
                  <td><code>int(x)</code> conversion</td>
                  <td>
                    <div className="learn-expression-line">
                      <code>int(4.5)</code>
                      <RevealResult expression="int(4.5)" answer="4" />
                    </div>
                  </td>
                  <td><code>int</code></td>
                </tr>
                <tr>
                  <td><code>str(x)</code> conversion</td>
                  <td>
                    <div className="learn-expression-line">
                      <code>str(7)</code>
                      <RevealResult expression="str(7)" answer="'7'" />
                    </div>
                  </td>
                  <td><code>str</code></td>
                </tr>
                <tr>
                  <td>repeat / concatenate strings</td>
                  <td>
                    <div className="learn-expression-line">
                      <code>&apos;ab&apos; * 3</code>
                      <RevealResult expression="'ab' * 3" answer="'ababab'" />
                    </div>
                    <div className="learn-expression-line">
                      <code>&apos;ab&apos; + &apos;cd&apos;</code>
                      <RevealResult expression="'ab' + 'cd'" answer="'abcd'" />
                    </div>
                  </td>
                  <td><code>str</code></td>
                </tr>
                <tr>
                  <td>incompatible operands</td>
                  <td>
                    <div className="learn-expression-line">
                      <code>&apos;7&apos; + 7</code>
                      <RevealResult expression="'7' + 7" answer="TypeError" />
                    </div>
                  </td>
                  <td>no value</td>
                </tr>
                <tr>
                  <td>comparison</td>
                  <td>
                    <div className="learn-expression-line">
                      <code>7 &gt; 5</code>
                      <RevealResult expression="7 > 5" answer="True" />
                    </div>
                    <div className="learn-expression-line">
                      <code>4 == &apos;4&apos;</code>
                      <RevealResult expression="4 == '4'" answer="False" />
                    </div>
                    <div className="learn-expression-line">
                      <code>4 != &apos;4&apos;</code>
                      <RevealResult expression="4 != '4'" answer="True" />
                    </div>
                  </td>
                  <td><code>bool</code></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <p className="learn-example-label">Try it yourself</p>
      <CodeCell
        title="Dividing two integers with / produces a float"
        code="print(8 / 2, type(8 / 2))"
        output="4.0 <class 'float'>"
        before="Predict the value and type produced by 8 / 2."
      />

      <p className="learn-takeaway">
        <strong>Remember:</strong> Read both the value and its type.
      </p>
    </>
  );
}

function ComparisonsLesson() {
  return (
    <>
      <LessonHeader
        index={1}
        summary="A comparison expression evaluates to the Boolean value True or False."
        goal="Predict when an equality comparison evaluates to False and when an operation raises TypeError."
      />

      <section className="learn-section" aria-labelledby="comparison-plain-title">
        <div>
          <h2 id="comparison-plain-title">A comparison evaluates to a Boolean value</h2>
          <p>
            The equality operator <code>==</code> compares two values. The resulting value is the
            Boolean literal <code>True</code> or <code>False</code>.
          </p>
          <div className="learn-table-wrap learn-compact-table-wrap">
            <table className="learn-table learn-compact-table">
              <thead>
                <tr><th>Expression</th><th>What happens</th><th>Why</th></tr>
              </thead>
              <tbody>
                <tr>
                  <td><code>4 == 4</code></td>
                  <td><code>True</code></td>
                  <td>both operands are the integer <code>4</code></td>
                </tr>
                <tr>
                  <td><code>4 == &apos;4&apos;</code></td>
                  <td><code>False</code></td>
                  <td>the integer <code>4</code> differs from the string <code>&apos;4&apos;</code></td>
                </tr>
                <tr>
                  <td><code>&apos;4&apos; + 4</code></td>
                  <td><code>TypeError</code></td>
                  <td><code>+</code> cannot concatenate a <code>str</code> and an <code>int</code></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <p className="learn-example-label">An interviewer asks you</p>
      <p className="learn-example-prompt">
        A colleague says the comparison below raises a <code>TypeError</code> because an{" "}
        <code>int</code> cannot be compared with a <code>str</code>. What does it actually produce,
        and why does the script continue?
      </p>
      <CodeCell
        title="Compare an int with a str"
        code={`qty = 4\nlabel = '4'\nsame = qty == label\nprint(same, type(same))`}
        output="False <class 'bool'>"
        before="Will the equality comparison raise an exception or evaluate to a Boolean value?"
        answer="same is False (bool). The equality operator can compare an int with a str; these two values are not equal. The expression '4' + 4 would raise TypeError."
      />

      <p className="learn-takeaway">
        <strong>Remember:</strong> Comparing an <code>int</code> with a <code>str</code> using{" "}
        <code>==</code> evaluates to <code>False</code>. Adding a <code>str</code> and an{" "}
        <code>int</code> raises a <code>TypeError</code>.
      </p>
    </>
  );
}

function PrecedenceLesson() {
  return (
    <>
      <LessonHeader
        index={2}
        summary="Python evaluates operators according to a defined precedence order."
        goal="Read a Python expression from the inside out, follow the order of operations, and work from left to right when operations share the same level."
      />

      <section className="learn-section" aria-labelledby="precedence-title">
        <div>
          <h2 id="precedence-title">Use the ladder from top to bottom</h2>
          <p>
            Levels 1–9 show operator precedence. Step 10 happens after the entire expression on
            the right side of <code>=</code> has been evaluated.
          </p>
          <ol className="learn-ladder">
            <li><code>( )</code><span>grouping</span></li>
            <li><code>**</code><span>exponentiation</span></li>
            <li><code>-x</code><span>unary negation</span></li>
            <li><code>* /</code><span>multiplication, division</span></li>
            <li><code>+ -</code><span>addition, subtraction</span></li>
            <li><code>&lt; &lt;= &gt; &gt;= == !=</code><span>comparison operators</span></li>
            <li><code>not</code><span>logical NOT</span></li>
            <li><code>and</code><span>logical AND</span></li>
            <li><code>or</code><span>logical OR</span></li>
            <li className="learn-ladder-assignment"><code>=</code><span>assignment after the right side is evaluated</span></li>
          </ol>
          <p className="learn-note">
            <code>=</code> is assignment syntax, not a precedence operator. Python evaluates the
            right side first, then assigns that result to the name on the left. Use the equality
            operator <code>==</code> to compare two values.
          </p>
          <p className="learn-note">
            In an arithmetic expression, the Boolean value <code>True</code> behaves like the
            integer <code>1</code>, and <code>False</code> behaves like the integer <code>0</code>.
          </p>
        </div>
      </section>

      <p className="learn-example-label">Worked example</p>
      <CodeCell
        title="Reduce one operation at a time"
        code={`base = 12\nextra = (base > 10) * 2 ** 3\ntotal = base + extra / 4 + (base == '12')\n\nprint("extra =", extra, type(extra))\nprint("total =", total, type(total))`}
        output={`extra = 8 <class 'int'>\ntotal = 14.0 <class 'float'>`}
        before="Evaluate grouping first, then exponentiation, multiplication, and division."
      />

      <CodeCell
        title="Check your own reduction"
        code={`n = 5\nscore = 2 ** 3 * (n > 2) + 10 / 4 - (n == '5')\nprint("score =", score, type(score))`}
        output="score = 10.5 <class 'float'>"
        before="Write one step per line and predict the exact type of score."
      />

      <p className="learn-example-label">Pair up</p>
      <p className="learn-example-prompt">
        Work it alone, then compare with your neighbour. Give the exact value and type of{" "}
        <code>a</code>, <code>b</code>, <code>c</code>, and <code>d</code>.
      </p>
      <CodeCell
        title="Reduce logical expressions"
        code={`slots = 0\nlisted = True\na = not (slots > 0)\nb = (slots > 0) and listed\nc = (slots > 0) or listed\nd = a + c * 2\n\nprint("a =", a, type(a))\nprint("b =", b, type(b))\nprint("c =", c, type(c))\nprint("d =", d, type(d))`}
        output={`a = True <class 'bool'>\nb = False <class 'bool'>\nc = True <class 'bool'>\nd = 3 <class 'int'>`}
        before="Reduce slots > 0 first, then apply not, and, or, multiplication, and addition."
        answer="slots > 0 is False. Therefore a is True, b is False, c is True, and d is 3 (int)."
      />

      <p className="learn-example-label">If time - finish at home</p>
      <p className="learn-example-prompt">
        Give the exact value and type of <code>p</code>, <code>q</code>, <code>r</code>,{" "}
        <code>s</code>, and <code>t</code>. Then decide which addition raises a{" "}
        <code>TypeError</code>.
      </p>
      <CodeCell
        title="Convert, repeat, concatenate, and compare"
        code={`code = "3"\nqty = 3\np = code * qty\nq = code + str(qty)\nr = qty + int(code)\ns = qty / 1\nt = code == qty\n\nprint("p =", p, type(p))\nprint("q =", q, type(q))\nprint("r =", r, type(r))\nprint("s =", s, type(s))\nprint("t =", t, type(t))`}
        output={`p = 333 <class 'str'>\nq = 33 <class 'str'>\nr = 6 <class 'int'>\ns = 3.0 <class 'float'>\nt = False <class 'bool'>`}
        before="Predict every value and type before running the cell."
        answer="p is '333' (str), q is '33' (str), r is 6 (int), s is 3.0 (float), and t is False (bool). code + qty raises TypeError because it tries to add a str and an int. code + str(qty) is valid because both operands are str values."
      />
    </>
  );
}

function FunctionsLesson() {
  return (
    <>
      <LessonHeader
        index={3}
        summary="A function is a named block of reusable code that executes when called."
        goal="Trace a function call and distinguish printed output from the returned value."
      />

      <section className="learn-section" aria-labelledby="function-plain-title">
        <div>
          <h2 id="function-plain-title">A function definition has a name, parameters, and a body</h2>
          <div className="learn-syntax" aria-label="Function definition pattern">
            <pre><code>{`def name(parameter):\n    body\n    return value`}</code></pre>
          </div>
          <dl className="learn-terms">
            <div><dt><code>def</code></dt><dd>keyword that begins a function definition</dd></div>
            <div><dt>parameter</dt><dd>name in the definition that receives an argument value</dd></div>
            <div><dt>argument</dt><dd>value passed to a function in a call</dd></div>
            <div><dt>function call</dt><dd>executes the function body</dd></div>
            <div><dt><code>return</code></dt><dd>statement that ends the call and supplies its returned value</dd></div>
          </dl>
        </div>
      </section>

      <section className="learn-section" aria-labelledby="call-order-title">
        <div>
          <h2 id="call-order-title">Trace a call in four moves</h2>
          <ol className="learn-call-steps">
            <li><strong>Evaluate</strong> the argument expression.</li>
            <li><strong>Bind</strong> its value to the parameter.</li>
            <li><strong>Execute</strong> the function body.</li>
            <li><strong>Replace</strong> the call expression with the returned value.</li>
          </ol>
          <p>
            In a nested call such as <code>f(g(2))</code>, Python finishes the inner call first.
            <code>print</code> shows a value on screen; <code>return</code> sends a value back so
            other code can use it.
          </p>
        </div>
      </section>

      <CodeCell
        title="Printed values versus the returned value"
        code={`def bump(n):\n    print("bump", n)\n    return n + 4\n\nout = bump(1) + bump(bump(2))\nprint("out =", out, type(out))`}
        output={`bump 1\nbump 2\nbump 6\nout = 15 <class 'int'>`}
        before="Write the printed lines in order, then predict out."
      />

      <p className="learn-takeaway">
        <strong>Remember:</strong> A function call becomes the value it returns.
      </p>
    </>
  );
}

function ConditionalsLesson() {
  return (
    <>
      <LessonHeader
        index={4}
        summary="A conditional statement selects code to execute by evaluating Boolean conditions."
        goal="Trace if, elif, and else branches in order and test exact boundary values."
      />

      <section className="learn-section" aria-labelledby="conditional-plain-title">
        <div>
          <h2 id="conditional-plain-title">Python evaluates branches from top to bottom</h2>
          <div className="learn-syntax" aria-label="Conditional statement pattern">
            <pre><code>{`if condition_1:\n    body_1\nelif condition_2:\n    body_2\nelse:\n    body_3`}</code></pre>
          </div>
          <ul className="learn-rule-list">
            <li><code>if</code> evaluates the first Boolean condition.</li>
            <li><code>elif</code> is evaluated only if every earlier condition was <code>False</code>.</li>
            <li><code>else</code> executes only if every preceding condition was <code>False</code>.</li>
            <li>A <code>return</code> statement ends the current function call immediately.</li>
          </ul>
        </div>
      </section>

      <section className="learn-section" aria-labelledby="boundary-title">
        <div>
          <h2 id="boundary-title">The boundary is where the answer changes</h2>
          <p>
            The value <code>10</code> is the boundary below. Notice that <code>&gt;</code> and
            <code>&gt;=</code> disagree exactly there.
          </p>
          <div className="learn-table-wrap learn-boundary-wrap">
            <table className="learn-table learn-boundary">
              <thead><tr><th>x</th><th>x &gt; 10</th><th>x &gt;= 10</th><th>x == 10</th></tr></thead>
              <tbody>
                <tr><td>9</td><td>False</td><td>False</td><td>False</td></tr>
                <tr><td><strong>10</strong></td><td><strong>False</strong></td><td><strong>True</strong></td><td><strong>True</strong></td></tr>
                <tr><td>11</td><td>True</td><td>True</td><td>False</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <p className="learn-example-label">Worked example</p>
      <CodeCell
        title="Part 1: order"
        code={`def tier(points):\n    if points >= 50:\n        return "silver"\n    if points >= 100:\n        return "gold"\n    return "bronze"\n\nprint(tier(120))`}
        output="silver"
        before="What does tier(120) return, and which condition is never evaluated?"
        answer="tier(120) returns 'silver'. The first condition is True, so return ends the call immediately. The points >= 100 condition is never evaluated."
      />

      <CodeCell
        title="Part 2: elif"
        code={`def feeA(weight):\n    f = 5\n    if weight > 10:\n        f = 8\n    if weight > 20:\n        f = 12\n    return f\n\ndef feeB(weight):\n    f = 5\n    if weight > 10:\n        f = 8\n    elif weight > 20:\n        f = 12\n    return f\n\nprint("feeA(25) =", feeA(25))\nprint("feeB(25) =", feeB(25))`}
        output={`feeA(25) = 12\nfeeB(25) = 8`}
        before="Mark every condition Python evaluates in each function."
        answer="feeA evaluates both independent if statements and returns 12. feeB skips elif after the first condition is True and returns 8."
      />

      <p className="learn-example-label">Practice</p>
      <CodeCell
        title="elif versus a plain if"
        code={`def rate(days):\n    r = 2\n    if days >= 7:\n        r = 5\n    elif days >= 30:\n        r = 9\n    return r\n\nprint("rate(30) =", rate(30))\nprint("rate(7) =", rate(7))\nprint("rate(6) =", rate(6))`}
        output={`rate(30) = 5\nrate(7) = 5\nrate(6) = 2`}
        before="Predict all three returned values. Then predict rate(30) if elif becomes a plain if."
        answer="With elif: rate(30) is 5, rate(7) is 5, and rate(6) is 2. If elif becomes a plain if, rate(30) becomes 9 because both conditions are evaluated."
      />

      <p className="learn-example-label">If time - finish at home</p>
      <CodeCell
        title="Test the boundary value"
        code={`def waive(total):\n    if total > 75:\n        return 0\n    return 6\n\nprint("waive(75) =", waive(75))\nprint("waive(76) =", waive(76))`}
        output={`waive(75) = 6\nwaive(76) = 0`}
        before="Predict both values. Then change > to >= and identify the one input where the answers differ."
        answer="With >, waive(75) is 6 and waive(76) is 0. With >=, both are 0. The two versions disagree only at the boundary value 75."
      />
    </>
  );
}

function LessonContent({ activeLesson }: { activeLesson: LessonSlug }) {
  switch (activeLesson) {
    case "1-4-values":
      return <ValuesLesson />;
    case "1-4-comparisons":
      return <ComparisonsLesson />;
    case "1-4-precedence":
      return <PrecedenceLesson />;
    case "1-5-functions":
      return <FunctionsLesson />;
    case "1-5-conditionals":
      return <ConditionalsLesson />;
  }
}

function ProgressFooter({
  activeLesson,
  complete,
  isComplete,
}: {
  activeLesson: LessonSlug;
  complete: (lesson: LessonSlug) => void;
  isComplete: boolean;
}) {
  const index = LESSONS.findIndex((lesson) => lesson.slug === activeLesson);
  const current = LESSONS[index];
  const next = LESSONS[index + 1] ?? null;

  if (next) {
    return (
      <footer className="learn-progress-footer">
        <div>
          <span className="learn-footer-label">Next page</span>
          <strong>{next.number} {next.title}</strong>
        </div>
        <Link
          href={`/learn/1/${next.slug}`}
          className="btn btn-primary"
          onClick={() => complete(activeLesson)}
        >
          Complete page {current.number} &amp; continue
        </Link>
      </footer>
    );
  }

  return (
    <footer className="learn-progress-footer">
      <div>
        <span className="learn-footer-label">End of this prototype</span>
        <strong>{isComplete ? "Module 1 Python pages complete" : "Finish Module 1"}</strong>
      </div>
      <button
        type="button"
        className={`btn${isComplete ? "" : " btn-primary"}`}
        onClick={() => complete(activeLesson)}
      >
        {isComplete ? "Completed" : "Mark Module 1 complete"}
      </button>
    </footer>
  );
}

export default function LearnView({ activeLesson }: { activeLesson: LessonSlug }) {
  const [completed, setCompleted] = useState<LessonSlug[]>([]);

  useEffect(() => {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]");
      if (Array.isArray(parsed)) setCompleted(parsed.filter(isLessonSlug));
    } catch {
      /* A blocked or malformed local store simply starts fresh. */
    }
  }, []);

  const markComplete = (lesson: LessonSlug) => {
    const next = completed.includes(lesson) ? completed : [...completed, lesson];
    setCompleted(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* Progress still updates for this visit. */
    }
  };

  return (
    <div className="learn-area">
      <header className="learn-mast">
        <div className="learn-mast-inner">
          <p className="learn-kicker">Interactive course notes</p>
          <h2>Python lab</h2>
          <p>One idea per page: understand it, predict the output, then run the code.</p>
        </div>
      </header>
      <div className="learn-layout">
        <aside className="learn-sidebar" aria-label="Module and page navigation">
          <label htmlFor="learn-module">Choose module</label>
          <select id="learn-module" defaultValue="1">
            <option value="1">Module 1</option>
            <option value="2" disabled>Module 2 (coming soon)</option>
          </select>

          <div className="learn-module-meta">
            <span>Module 1 progress</span>
            <strong>{completed.length} / {LESSONS.length}</strong>
          </div>
          <div
            className="learn-progress-track"
            role="progressbar"
            aria-label="Module 1 completion"
            aria-valuemin={0}
            aria-valuemax={LESSONS.length}
            aria-valuenow={completed.length}
          >
            <span style={{ width: `${(completed.length / LESSONS.length) * 100}%` }} />
          </div>

          <nav className="learn-page-nav" aria-label="Module 1 pages">
            <p>Python concepts we learn this week</p>
            {LESSONS.map((lesson) => {
              const active = lesson.slug === activeLesson;
              const done = completed.includes(lesson.slug);
              return (
                <Link
                  key={lesson.slug}
                  href={`/learn/1/${lesson.slug}`}
                  className={active ? "active" : undefined}
                  aria-current={active ? "page" : undefined}
                >
                  <span className="learn-page-number">
                    {done ? `✓ ${lesson.number} ` : `${lesson.number} `}
                  </span>
                  <span>{lesson.title}</span>
                </Link>
              );
            })}
          </nav>
          <p className="learn-sidebar-note">
            The guided setup and agent workflow stay in the handout.
          </p>
        </aside>

        <article className="learn-article">
          <LessonContent activeLesson={activeLesson} />
          <ProgressFooter
            activeLesson={activeLesson}
            complete={markComplete}
            isComplete={completed.includes(activeLesson)}
          />
        </article>
      </div>
    </div>
  );
}
