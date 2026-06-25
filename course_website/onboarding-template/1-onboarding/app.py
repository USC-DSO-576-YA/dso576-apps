"""DSO-576 setup test app.

Run from the project root with:  uv run streamlit run 1-onboarding/app.py

If your browser opens a page titled "Setup works!" with a chart, Streamlit and
the data stack are installed correctly. Press Ctrl + C in the terminal to stop.
"""

import numpy as np
import pandas as pd
import streamlit as st

st.title("Setup works!")
st.write("If you can see this page and the chart below, your laptop is ready for DSO-576.")

# A tiny deterministic chart so the page always looks the same.
x = np.arange(0, 50)
data = pd.DataFrame({"value": np.sin(x / 5.0)}, index=x)
st.line_chart(data)

st.success("All set. You can close this tab and stop the app (Ctrl + C in the terminal).")
