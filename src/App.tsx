import { ThemeProvider } from "./theme/ThemeProvider";
import { DesignPreview } from "./preview/DesignPreview";

function App() {
  return (
    <ThemeProvider>
      <DesignPreview />
    </ThemeProvider>
  );
}

export default App;
