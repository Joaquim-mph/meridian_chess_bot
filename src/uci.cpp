#include "search.hpp"
#include "eval.hpp"
#include <iostream>
#include <mutex>
#include <thread>

using namespace chess;

namespace {
std::mutex output;
void send(const std::string &line) {
    std::lock_guard lock(output);
    std::cout << line << std::endl;
}

void info(const Result &r) {
    std::ostringstream out;
    out << "info depth " << r.depth << " seldepth " << r.seldepth << " score ";
    if (std::abs(r.score)>=MateBound) {
        int moves=(Mate-std::abs(r.score)+1)/2;
        out << "mate " << (r.score<0 ? -moves : moves);
    } else out << "cp " << r.score;
    out << " nodes " << r.nodes << " time " << r.ms << " nps "
        << r.nodes*1000/std::max<int64_t>(1,r.ms) << " pv";
    for (Move m : r.pv) out << ' ' << uci(m);
    send(out.str());
}

bool position(std::istringstream &in,Board &b,std::vector<Bits> &previous) {
    Board next;
    std::string token,fen;
    in>>token;
    if (token=="startpos") {
        fen=Start;
        if (in>>token && token!="moves") return false;
    } else if (token=="fen") {
        while (in>>token && token!="moves") fen+=token+" ";
    } else return false;
    if (!next.load(fen)) return false;
    std::vector<Bits> history;
    while (in>>token) {
        Move m=next.parse(token);
        if (!m) return false;
        history.push_back(next.key);
        next.play(m);
        if (!next.halfmove) history.clear();
    }
    b=next;
    previous.swap(history);
    return true;
}

Limits parseLimits(std::istringstream &in,int side,int overhead) {
    Limits lim;
    std::string token;
    int64_t time=-1,inc=0,movetime=-1,moves=30;
    while (in>>token) {
        if (token=="depth") in>>lim.depth;
        else if (token=="nodes") in>>lim.nodes;
        else if (token=="movetime") in>>movetime;
        else if (token=="movestogo") in>>moves;
        else if (token==(side ? "btime" : "wtime")) in>>time;
        else if (token==(side ? "binc" : "winc")) in>>inc;
        else if (token=="infinite") return Limits{};
    }
    if (movetime>=0) lim.hardMs=std::max<int64_t>(1,movetime-std::min<int64_t>(overhead,movetime/10));
    else if (time>=0) {
        int64_t usable=std::max<int64_t>(1,time-overhead);
        int64_t target=usable/std::clamp<int64_t>(moves,1,40)+inc*3/4;
        lim.softMs=std::clamp<int64_t>(target,1,usable/3+1);
        lim.hardMs=std::min(usable,lim.softMs*4);
    }
    return lim;
}
} // namespace

int main() {
    Board b;
    b.load(Start);
    std::vector<Bits> previous;
    auto engine=std::make_unique<Search>();
    std::thread worker;
    auto finish=[&](bool stop) {
        if (worker.joinable()) {
            if (stop) engine->stop=true;
            worker.join();
        }
    };
    int overhead=12;
    std::string line;
    bool infinite=false;
    while (std::getline(std::cin,line)) {
        std::istringstream in(line);
        std::string cmd;
        if (!(in>>cmd)) continue;
        if (cmd=="uci") {
            send("id name Meridian\nid author OpenAI\noption name Hash type spin default 32 min 1 max 1024\n"
                 "option name Threads type spin default 1 min 1 max 16\noption name Move Overhead type spin default 12 min 0 max 5000\nuciok");
        } else if (cmd=="isready") send("readyok");
        else if (cmd=="quit") { finish(true); return 0; }
        else if (cmd=="stop") finish(true);
        else if (cmd=="ucinewgame") { finish(true); engine->clear(); }
        else if (cmd=="setoption") {
            finish(true);
            std::string token,name;
            in>>token;
            while (in>>token && token!="value") name+=(name.empty()?"":" ")+token;
            int value;
            if (!(in>>value)) continue;
            if (name=="Hash") engine->resize(value);
            if (name=="Threads") engine->setThreads(value);
            if (name=="Move Overhead") overhead=std::clamp(value,0,5000);
        } else if (cmd=="position") {
            finish(true);
            if (!position(in,b,previous)) send("info string invalid position or move");
        } else if (cmd=="go") {
            finish(true);
            Limits limits=parseLimits(in,b.side,overhead);
            infinite=!limits.hardMs && limits.nodes==UINT64_MAX && limits.depth==MaxPly-2;
            engine->stop=false;
            worker=std::thread([&,limits] {
                Result r=engine->think(b,previous,limits,info);
                while (infinite && !engine->stop)
                    std::this_thread::sleep_for(std::chrono::milliseconds(1));
                send("info nodes "+std::to_string(r.nodes)+" time "+std::to_string(r.ms));
                send("bestmove "+uci(r.move));
            });
        } else if (cmd=="eval") send("info string eval "+std::to_string(eval::evaluate(b)));
        else if (cmd=="perft") {
            int d;
            if (in>>d && d>=0 && d<=10) send("nodes "+std::to_string(perft(b,d)));
        }
    }
    finish(infinite);
}
