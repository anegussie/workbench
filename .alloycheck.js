() => { const g = s => BY_S.get(s); return ["Fe","Cr","Ni"].map(s => s + " mp=" + g(s).mp + " rho=" + g(s).rho + " young=" + g(s).young + " tc=" + g(s).tc + " phase=" + g(s).phase).join(" | "); }
