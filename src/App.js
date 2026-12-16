import './App.scss';
import Header from './components/Header';
import Home from './components/Home';
import Modal from './components/Modal';

function App() {
  return (
    <div id='mainDiv' className="container flexCol">
      <Header />
      <div className="flexRow flexGrow">
        <Home />
        <Modal />
      </div>
    </div>
  );
}

export default App;
