#define MERIDIAN_PRIORS
#include "eval.hpp"
#include <cmath>
#include <iostream>
#include <random>
#include <unordered_map>

using namespace chess;
using namespace chess::eval;

// The archive uses simple SAN without annotations, comments or variations.
Move parseSan(const Board &b, std::string s) {
    if (s.empty()) return 0;
    if (s.back()=='+' || s.back()=='#') s.pop_back();
    if (s=="O-O" || s=="O-O-O") {
        int king=b.king(b.side);
        return b.parse(name(king)+name(king+(s=="O-O" ? 2 : -2)));
    }
    const std::string symbols=" PNBRQK";
    int promotion=0;
    if (s.size()>2 && s[s.size()-2]=='=') {
        promotion=int(symbols.find(s.back()));
        s.resize(s.size()-2);
    }
    if (s.size()<2) return 0;
    int t=s[s.size()-2]-'a'+8*(s.back()-'1');
    s.resize(s.size()-2);
    int k=Pawn,f=-1,r=-1;
    for (char ch : s) {
        if (ch>='A' && ch<='Z') k=int(symbols.find(ch));
        if (ch>='a' && ch<='h') f=ch-'a';
        if (ch>='1' && ch<='8') r=ch-'1';
    }
    for (Move m : b.generate()) {
        if (to(m)!=t || kind(b.squares[from(m)])!=k || promotion!=promo(m)) continue;
        if (f!=-1 && file(from(m))!=f) continue;
        if (r!=-1 && rank(from(m))!=r) continue;
        if (Board(b).play(m)) return m;
    }
    return 0;
}

struct Term { int16_t i, n; };
struct Sample { unsigned begin,end; float phase,result; };
std::vector<Term> terms;
std::vector<Sample> train,valid;
void record(const Board &b,float target,bool validation) {
    int counts[N]{};
    auto sink=[&](int i,int n) { counts[i]+=n; };
    features(b,sink);
    unsigned start=terms.size();
    for (int i=0;i<N;++i) if (counts[i]) terms.push_back({int16_t(i),int16_t(counts[i])});
    (validation ? valid : train).push_back({start,unsigned(terms.size()),phase(b)/24.f,target});
}

void readGames() {
    std::unordered_map<uint64_t,int> openings;
    std::string line,token;
    // Split on the resulting position, including transposed move orders.
    for (int i=0;i<512;++i) {
        std::getline(std::cin,line);
        Board b;
        b.load(Start);
        std::istringstream row(line);
        while (row>>token) {
            auto m=b.parse(token);
            if (!m || !b.play(m)) throw std::runtime_error("invalid opening");
        }
        openings[b.key]=i;
    }
    int games=0,skipped=0;
    while (std::getline(std::cin,line)) {
        std::istringstream row(line);
        float result;
        row>>result;
        Board b;
        b.load(Start);
        int ply=0,idx=-1;
        while (row>>token) {
            auto m=parseSan(b,token);
            Board next=b;
            if (!m || !next.play(m)) throw std::runtime_error("SAN "+token+" in "+line);
            // Restrict to quiet moments. Exclude late repetitions and forced mates.
            if (ply>=14 && b.halfmove<24 && b.quiet(m) && !b.check() && !next.check())
                record(b,result,idx>=352);
            b=next;
            if (++ply==10) {
                auto it=openings.find(b.key);
                if (it==openings.end() || it->second>=384) { ++skipped; break; }
                idx=it->second;
            }
        }
        ++games;
    }
    std::cerr << games << " games, skipped " << skipped << ", train " << train.size()
              << ", validation " << valid.size() << std::endl;
    if (valid.empty() || train.empty()) throw std::runtime_error("empty split");
}

using Vec=std::array<double,2*N>;
double loss(const Sample &s,const Vec &w,Vec *gradient) {
    double mg=0,eg=0;
    for (unsigned j=s.begin;j<s.end;++j) {
        auto [i,n]=terms[j];
        mg+=w[2*i]*n;
        eg+=w[2*i+1]*n;
    }
    double x=(mg*s.phase+eg*(1-s.phase))/185;
    double prob=1/(1+std::exp(-x));
    if (gradient) {
        double dm=(prob-s.result)*s.phase, de=(prob-s.result)*(1-s.phase);
        for (unsigned j=s.begin;j<s.end;++j) {
            auto [i,n]=terms[j];
            (*gradient)[2*i]+=dm*n;
            (*gradient)[2*i+1]+=de*n;
        }
    }
    return std::log1p(std::exp(x))-s.result*x;
}

int main() {
    readGames();
    Vec initial{},firstMoment{},secondMoment{};
    for (int i=0;i<N;++i) {
        initial[2*i]=priors()[i].mg;
        initial[2*i+1]=priors()[i].eg;
    }
    Vec w=initial,best=w;
    double bestLoss=1e9;
    std::mt19937 rng(147);
    for (int epoch=0;epoch<=32;++epoch) {
        double err=0;
        for (const auto &s : valid) err+=loss(s,w,nullptr);
        err/=valid.size();
        if (err<bestLoss) { bestLoss=err; best=w; }
        std::cerr << epoch << " log loss " << err << " pawn " << w[2] << "/" << w[3]
                  << " queen " << w[10] << "/" << w[11] << std::endl;
        if (epoch==32) break;
        for (size_t i=train.size();i>1;--i) std::swap(train[i-1],train[rng()%i]);
        for (size_t j=0;j<train.size();j+=4096) {
            Vec grad{};
            for (size_t k=j;k<std::min(j+4096,train.size());++k) loss(train[k],w,&grad);
            for (int i=0;i<2*N;++i) {
                // Pull rarely activated terms toward their chess priors.
                double penalty=i<2*Pst ? .003 : .055;
                double g=grad[i]+penalty*(w[i]-initial[i]);
                auto &m=firstMoment[i], &v=secondMoment[i];
                m=.9*m+.1*g;
                v=.99*v+.01*g*g;
                double rate=(epoch<18 ? .32 : epoch<27 ? .12 : .035);
                w[i]-=rate*m/(std::sqrt(v)+1e-6);
            }
        }
    }
    std::cout << "// Generated by tune/tune.cpp. Order follows eval::Feature.\n"
                 "inline constexpr std::array<Score,N> fitted{{\n";
    for (int i=0;i<N;++i) {
        if (!(i%6)) std::cout << "    ";
        std::cout << "{" << std::lround(best[2*i]) << "," << std::lround(best[2*i+1]) << "},";
        if (i%6==5 || i==N-1) std::cout << '\n';
        else std::cout << " ";
    }
    std::cout << "}};\n";
}
