#pragma once
#include "board.hpp"
#include <iostream>
#include <unordered_map>

namespace chess {
// The archive uses simple SAN without annotations, comments or variations.
inline Move parseSan(const Board &b, std::string s) {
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

template<class Record>
void readGames(Record record) {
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
                record(b,result,idx>=352,games);
            b=next;
            if (++ply==10) {
                auto it=openings.find(b.key);
                if (it==openings.end() || it->second>=384) { ++skipped; break; }
                idx=it->second;
            }
        }
        ++games;
    }
    std::cerr << games << " games, skipped " << skipped << std::endl;
}
} // namespace chess
