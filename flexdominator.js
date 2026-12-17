const log = require("./logger.js");

class flexDominator {
    constructor(masterEmit, defcon) 
    {
        this.Emitter = masterEmit;
        this.Defcon = defcon;
    }

    // todo
    xmit(elm, flx)
    {

        let sl = this.getRequestedSlice(elm);

        flx["Slice"+sl].tx = elm.State;
        
        this.Emitter.emit("cptt", sl, this.getRealSlice(sl, flx), elm.State);
        //return "xmit "+elm.State;
    }

    // TUNE: tune carrier on the slice of this deck.
    // Button type 2 (toggle): first press = TUNE on (LED lit), second press = TUNE off.
    //
    // Optional external tuner sequence: if "TuneScript" is set in defaults.json
    // (e.g. "C:\\Scripts\\acoplarFlex.ps1"), every press runs that PowerShell
    // script instead of toggling TUNE. The script handles the tuner relay and
    // the TUNE carrier itself (e.g. Sonoff relay via Home Assistant + JC-3).
    tune(elm, flx)
    {
        let script = this.Defcon && this.Defcon.TuneScript;
        if(script && String(script).trim() !== "")
        {
            this.runTuneScript(String(script).trim(), elm.Id);
            return null;
        }

        let sl = this.getRequestedSlice(elm);
        let s = flx["Slice"+sl];
        let on = (elm.State == 1) ? 1 : 0;

        if(on && s && s.tx == 0)
            flx.fire("slice s "+ this.getRealSlice(sl, flx) + " tx=1");

        log.info("TUNE " + (on ? "ON" : "OFF") + " (slice " + sl + ")");
        return "transmit tune " + on;
    }

    runTuneScript(script, ledId)
    {
        try
        {
            const { spawn } = require("node:child_process");
            const ext = script.toLowerCase().endsWith(".ps1");
            const child = ext
                ? spawn("powershell.exe",
                    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script],
                    { stdio: "ignore", windowsHide: true })
                : spawn(script, [], { stdio: "ignore", windowsHide: true, shell: true });
            // Note: no "detached" and no "-WindowStyle Hidden" — on Windows that combination
            // starts PowerShell without a console and the script silently never runs.
            child.on("error", (e) =>
            {
                log.error("TuneScript failed: " + e.message);
                if(ledId !== undefined)
                    this.Emitter.emit("ledoff", ledId);
            });
            child.on("exit", (c) =>
            {
                if(c) log.warn("TuneScript exit code " + c);
                // LED stays lit while the tuner script runs; switch it off when done
                if(ledId !== undefined)
                    this.Emitter.emit("ledoff", ledId);
            });
            child.unref();
            log.info("TUNE via script: " + script);
        }
        catch(e)
        {
            log.error("TuneScript failed: " + e.message);
        }
    }

    // Speech processor (PROC) on/off. Button type 1 = toggle with LED.
    proc(elm, flx)
    {
        let on = (elm.State == 1) ? 1 : 0;
        log.info("PROC " + (on ? "ON" : "OFF"));
        return "transmit set speech_processor_enable=" + on;
    }

    // Speech processor level: each press NOR -> DX -> DX+ -> NOR ...
    procLevel(elm, flx)
    {
        const names = ["NOR", "DX", "DX+"];
        this.ProcLevel = ((this.ProcLevel ?? 0) + 1) % 3;
        log.info("PROC level " + names[this.ProcLevel]);
        return "transmit set speech_processor_level=" + this.ProcLevel;
    }

    modes(elm, flx)
    {
        let sl = this.getRequestedSlice(elm);
        let n_mode = this.#getNext(flx["Slice"+sl].mode, flx["Slice"+sl].mode_list, this.Defcon.NotValidModes);

        flx["Slice"+sl].mode = n_mode;
        return "slice s "+ this.getRealSlice(sl, flx) + " mode=" + n_mode;
    }

    #getNext(mode, modelist, notlist = null)
    {
        let cur_idx = modelist.indexOf(mode);
        cur_idx++;

        if(cur_idx == modelist.length)
            cur_idx = 0;

        if(notlist != null)
        {
            while(notlist.indexOf(modelist[cur_idx]) > -1)
            {
                cur_idx++;
    
                if(cur_idx == modelist.length)
                    cur_idx = 0;
            }    
        }

        return modelist[cur_idx];
    }

    #hundret27to100Converter(value127)
    {
        return Math.round(value127*0.7874);
    }

    #Spreader(state, factor, middle = 64)
    {
        let realstate = state-middle; 
        return Math.round(realstate*factor);
    }

    rit(elm, flx)
    {
        let sl = this.getRequestedSlice(elm);

        let ritfac = this.Defcon.RitFreq[0]/63;
        if(flx["Slice"+sl].mode == "CW")
            ritfac=this.Defcon.RitFreq[1]/63;

        let getRealRit = this.#Spreader(elm.State, ritfac)

        if(getRealRit == 0 )
            return "slice s "+ this.getRealSlice(sl, flx) + " rit_on=0 rit_freq=0";

        return "slice s "+ this.getRealSlice(sl, flx) + " rit_on=1 rit_freq=" + this.#Spreader(elm.State, ritfac);
    }

    xit(elm, flx)
    {
        let sl = this.getRequestedSlice(elm);

        let ritfac = this.Defcon.RitFreq[0]/63;
        if(flx["Slice"+sl].mode == "CW")
            ritfac=this.Defcon.RitFreq[1]/63;

        let getRealRit = this.#Spreader(elm.State, ritfac)

        if(getRealRit == 0 )
            return "slice s "+ this.getRealSlice(sl, flx) + " xit_on=0 xit_freq=0";

        return "slice s "+ this.getRealSlice(sl, flx) + " xit_on=1 xit_freq=" + this.#Spreader(elm.State, ritfac);
    }

    volume(elm, flx)
    {
        let sl = this.getRequestedSlice(elm);
        //audio client id slice 0 gain 10
        return "audio client "+ flx.client_handle + " slice " +  this.getRealSlice(sl, flx) + " gain " + this.#hundret27to100Converter(elm.State);
    }

    agc(elm, flx)
    {
        let sl = this.getRequestedSlice(elm);

        return "slice s "+ this.getRealSlice(sl, flx) + " agc_threshold=" + elm.State;
    }

    // Jog tuning with acceleration (set JogCoolDown = 0 so every jog tick arrives here).
    // - Every tick counts (none dropped); speed = smoothed time between raw ticks.
    // - Own target frequency while turning, so late echoes from the radio (VPN latency)
    //   never pull the VFO back. Integer Hz, snapped to the slice step grid.
    // - Commands to the radio are rate-limited (JogSendMs); the final position is always sent.
    // defaults.json (all optional):
    //   "JogAccel":  [[ms, multiplier], ...] ascending by ms, compared to the smoothed tick interval
    //   "JogSendMs": 25    min. time between tune commands
    //   "JogIdleMs": 1000  after this pause the radio frequency is read again
    vfo(elm, flx)
    {
        let sl = this.getRequestedSlice(elm);
        let s = flx["Slice"+sl];
        let stepHz = Math.max(1, Math.round(Number(s.step) || 1));
        let now = Date.now();
        let idleMs = Number(this.Defcon.JogIdleMs) || 1000;
        let sendMs = Number(this.Defcon.JogSendMs) || 25;

        if(!this.Jog) this.Jog = {};
        let j = this.Jog[sl];
        let active = j !== undefined && (now - j.ms) < idleMs;
        if(!active)
        {
            if(j && j.timer) clearTimeout(j.timer);
            j = this.Jog[sl] = { hz: Math.round(s.RF_frequency * 1e6), ms: now, ema: 1000, sent: 0, timer: null };
        }
        else
        {
            let dt = now - j.ms;
            j.ema = j.ema * 0.6 + dt * 0.4;
            j.ms = now;
        }

        let mult = 1;
        let table = Array.isArray(this.Defcon.JogAccel) ? this.Defcon.JogAccel : [[8,10],[15,5],[30,2]];
        for(const [ms, m] of table)
        {
            if(j.ema < ms) { mult = m; break; }
        }

        let dir = (elm.State == 1) ? 1 : -1;
        j.hz = Math.round((j.hz + dir * stepHz * mult) / stepHz) * stepHz;
        s.RF_frequency = j.hz / 1e6;

        let real = this.getRealSlice(sl, flx);
        let cmd = () => "slice tune " + real + " " + (j.hz / 1e6);
        log.debug("jog slice "+sl+" ema="+Math.round(j.ema)+"ms x"+mult+" -> "+j.hz+" Hz");

        if(now - j.sent >= sendMs)
        {
            j.sent = now;
            if(j.timer) { clearTimeout(j.timer); j.timer = null; }
            return cmd();
        }
        if(!j.timer)
        {
            j.timer = setTimeout(() => {
                j.timer = null;
                j.sent = Date.now();
                flx.fire(cmd());
            }, sendMs - (now - j.sent));
        }
        return null;
    }

    steps(elm, flx)
    {
        let sl = this.getRequestedSlice(elm);
        flx["Slice"+sl].step = this.#getNext(flx["Slice"+sl].step, flx["Slice"+sl].step_list, this.Defcon.NotValidSteps);

        return "slice s "+ this.getRealSlice(sl, flx) + " step=" + flx["Slice"+sl].step;
    }

    filters(elm, flx)
    {
        let sl = this.getRequestedSlice(elm);

        let fildif = flx["Slice"+sl].filter_hi-flx["Slice"+sl].filter_lo;
        if(flx["Slice"+sl].mode=="CW" || flx["Slice"+sl].mode=="AM")
        {
            let n_fil = this.#getNext(fildif, flx.CWFilter, null)

            let half = n_fil/2;
            flx["Slice"+sl].filter_lo= -half;
            flx["Slice"+sl].filter_hi= half;

        }
        else if(flx["Slice"+sl].mode=="LSB" || flx["Slice"+sl].mode=="DIGL")
        {
            flx["Slice"+sl].filter_hi = -100;

            fildif = (-1)*flx["Slice"+sl].filter_lo+flx["Slice"+sl].filter_hi;
            let n_fil = this.#getNext(fildif, flx.Filter, null);

            flx["Slice"+sl].filter_lo= flx["Slice"+sl].filter_hi-n_fil;
        }
        else if(flx["Slice"+sl].mode=="RTTY")
        {
            let fildif = flx["Slice"+sl].filter_hi-flx["Slice"+sl].filter_lo;

            if(fildif == 270)
                fildif=250;

            let n_fil = this.#getNext(fildif, flx.CWFilter, null)

            let half = n_fil/2;

            flx["Slice"+sl].filter_lo= -half-85;
            flx["Slice"+sl].filter_hi= half-85;

            flx["Slice"+sl].filter_hi= flx["Slice"+sl].filter_lo+n_fil;
        }
        else
        {
            flx["Slice"+sl].filter_lo = 100;

            fildif = flx["Slice"+sl].filter_hi-flx["Slice"+sl].filter_lo
            let n_fil = this.#getNext(fildif, flx.Filter, null);

            flx["Slice"+sl].filter_hi= flx["Slice"+sl].filter_lo+n_fil;
        }

        flx["Slice"+sl].InitFilterBW = flx["Slice"+sl].filter_hi-flx["Slice"+sl].filter_lo;

        return "filt "+ this.getRealSlice(sl, flx)+" "+ flx["Slice"+sl].filter_lo +" "+flx["Slice"+sl].filter_hi;
    }

    toggleRXANT(elm, flx)
    {
        let sl = this.getRequestedSlice(elm);

        let antNum = 1;
        let rxnum = "A";

        if(sl == 1)
        {
            antNum = 2;
            rxnum = "B";    
        }

        if(flx["Slice"+sl].rxant == flx["Slice"+sl].txant)
            flx["Slice"+sl].rxant = "RX_"+rxnum;
        else
            flx["Slice"+sl].rxant = flx["Slice"+sl].txant;

        return "slice s "+ this.getRealSlice(sl, flx) + " rxant=" + flx["Slice"+sl].rxant;
    }

    toggleTXANT(elm, flx)
    {
        let sl = this.getRequestedSlice(elm);

        if(flx["Slice"+sl].txant == "ANT1")
            flx["Slice"+sl].txant = "ANT2";
        else
            flx["Slice"+sl].txant = "ANT1";

        return "slice s "+ this.getRealSlice(sl, flx) + " txant=" + flx["Slice"+sl].txant;
    }

    panBW(elm, flx)
    {
        let sl = this.getRequestedSlice(elm);

        if(flx.PanBW.indexOf(flx["Slice"+sl].panbandwidth) == -1)
        {
            flx["Slice"+sl].panbandwidth = flx.PanBW[flx.PanBW.length-1];
        }

        let n_bw = this.#getNext(flx["Slice"+sl].panbandwidth, flx.PanBW, null);
        flx["Slice"+sl].panbandwidth = n_bw;

        setTimeout(() => this.Emitter.emit("ct", flx["Slice"+sl].RF_frequency), 1000);
        return "display panf s "+ flx["Slice"+sl].pan + " bandwidth=" + flx["Slice"+sl].panbandwidth;
    }

    // Touch on jog platter: center the panadapter that owns this slice on the slice frequency.
    center(elm, flx)
    {
        if(elm.State != 1)
            return null;
        let sl = this.getRequestedSlice(elm);
        let s = flx["Slice"+sl];
        if(!s || s.pan === undefined || s.RF_frequency === undefined)
            return null;
        log.debug("center pan " + s.pan + " on " + s.RF_frequency);
        return "display pan s " + s.pan + " center=" + s.RF_frequency;
    }
    fadePan(elm, flx)
    {
        if(flx.SliceNumbs.length < 2)
            return null;
        
        let val = this.#Spreader(this.#hundret27to100Converter(elm.State), 1, 50);

        let cv = (50+val);

        if(cv < 50)
        {
            return "audio client "+ flx.client_handle + " slice "+ this.getRealSlice(0, flx)+" pan " + cv;
        }
        return "audio client "+ flx.client_handle + " slice "+ this.getRealSlice(1, flx)+" pan " + cv;
    }

    fadeSO2R(elm, flx)
    {
        if(flx.SliceNumbs.length < 2)
            return null;

        let val = this.#hundret27to100Converter(elm.State);

        if(val<3)
        {
            this.Emitter.emit("fadeSO2R", flx, 0, this.getRealSlice(0, flx), this.getRealSlice(1, flx));
        }
        else if(val>97)
        {
            this.Emitter.emit("fadeSO2R", flx, 1, this.getRealSlice(0, flx), this.getRealSlice(1, flx));

        }
        else
        {
            this.Emitter.emit("fadeSO2R", flx, 2, this.getRealSlice(0, flx), this.getRealSlice(1, flx));
        }
    }

    fadeSO2RMix(elm, flx)
    {
        if(flx.SliceNumbs.length < 2)
            return null;

        let val = this.#hundret27to100Converter(elm.State);

        if(val<3)
        {
            this.Emitter.emit("fadeSO2RMix", flx, 0, this.getRealSlice(0, flx), this.getRealSlice(1, flx));
        }
        else if(val>97)
        {
            this.Emitter.emit("fadeSO2RMix", flx, 1, this.getRealSlice(0, flx), this.getRealSlice(1, flx));

        }
        else
        {
            this.Emitter.emit("fadeSO2RMix", flx, 2, this.getRealSlice(0, flx), this.getRealSlice(1, flx))
        }
    }

    freeFilter(elm, flx)
    {

        let sl = this.getRequestedSlice(elm, flx);
        let val = (this.#hundret27to100Converter(elm.State));

        let fildif = flx["Slice"+sl].InitFilterBW;
        let newval = 0; 
        let neloval = 0; 

        if(flx["Slice"+sl].mode=="USB")
        {
            if(val<50)
            {
                newval= flx["Slice"+sl].filter_lo + flx["Slice"+sl].filter_hi-(((50-val)*2/100)*fildif);
            }
            else if(val==50)
            {
                newval= flx["Slice"+sl].filter_lo + fildif;
            }
            else{
                newval= flx["Slice"+sl].filter_lo + flx["Slice"+sl].filter_hi+(((val-50)*2/100)*fildif);
            }    
            return "filt "+this.getRealSlice(sl, flx)+" "+ flx["Slice"+sl].filter_lo +" "+newval;
        }
        else if(flx["Slice"+sl].mode=="LSB")
        {
            if(val<50)
            {
                newval= flx["Slice"+sl].filter_lo + (((50-val)*2/100)*fildif) -100;
            }
            else if(val==50)
            {
                newval= flx["Slice"+sl].filter_hi - fildif;
            }
            else{
                newval= flx["Slice"+sl].filter_lo - (((val-50)*2/100)*fildif);
            }    
            return "filt "+this.getRealSlice(sl, flx)+" "+ newval +" "+flx["Slice"+sl].filter_hi;
        }
        else if(flx["Slice"+sl].mode=="CW")
        {
            let half = fildif/2;
            if(val<50)
            {
                neloval=-1*half-((val-50)*2/100)*half;
                newval=half+((val-50)*2/100)*half;
            }
            else if(val==50)
            {
                neloval= -1*half;
                newval= half;
            }
            else
            {
                neloval=-1*half-((val-50)*2/100)*half;
                newval=half+((val-50)*2/100)*half;
            }    
            return "filt "+this.getRealSlice(sl, flx)+" "+ neloval +" "+newval;
        }
    }

    monitor(elm, flx)
    {
        return "transmit s mon="+elm.State;
    }

    cwxLoopBtnL(elm, flx)
    {
        switch (elm.Id) {
            case "6|16":
                if(this.Defcon.CWMakro[0] !== undefined)
                    return "cwx send "+this.#convertSpace(this.Defcon.CWMakro[0]); 
            case "6|17":
                if(this.Defcon.CWMakro[1] !== undefined)
                    return "cwx send "+this.#convertSpace(this.Defcon.CWMakro[1]);
            case "6|18":
                if(this.Defcon.CWMakro[2] !== undefined)
                    return "cwx send "+this.#convertSpace(this.Defcon.CWMakro[2]);
            case "6|19":
                if(this.Defcon.CWMakro[3] !== undefined)
                    return "cwx send "+this.#convertSpace(this.Defcon.CWMakro[3]);
        }
        return null;
    }

    cwxLoopBtnR(elm, flx)
    {
        switch (elm.Id) {
            case "7|16":
                if(this.Defcon.CWMakro[4] !== undefined)
                    return "cwx send "+this.#convertSpace(this.Defcon.CWMakro[4]);                 
            case "7|17":
                if(this.Defcon.CWMakro[5] !== undefined)
                    return "cwx send "+this.#convertSpace(this.Defcon.CWMakro[5]);
            case "7|18":
                if(this.Defcon.CWMakro[6] !== undefined)
                    return "cwx send "+this.#convertSpace(this.Defcon.CWMakro[6]);
            case "7|19":
                if(this.Defcon.CWMakro[7] !== undefined)
                    return "cwx send "+this.#convertSpace(this.Defcon.CWMakro[7]);             
        }
        return null;
    }

    #convertSpace(txtcmd)
    {
        return txtcmd.replaceAll(" ", String.fromCharCode(127));
    }

    setdefault(elm, flx)
    {
        this.Emitter.emit("def", flx.Slice0.RF_frequency, flx.Slice0.mode);
    }

    configMode(elm, flx)
    {
        this.Emitter.emit("con");
    }

    toggleLayer(elm, flx)
    {
        //elm.toggleState();
        this.Emitter.emit("tgl", elm);
    }

    toggleSlices(elm, flx)
    {
       flx.SliceNumbs.reverse(); 

       let s0 = flx.Slice0;
       let s1 = flx.Slice1;
       
       flx.Slice0 = s1;
       flx.Slice1 = s0;

       this.Emitter.emit("so2rRefresh", flx);   // re-apply crossfader audio to the swapped slices
    }

    // Put TX on a fixed slice letter: left headphone = slice A, right headphone = slice B,
    // whatever deck the slices are on (VINYL swap or reversed order at start-up).
    setTx(elm, flx)
    {
        if(elm.State === 0 && elm.BtnTyp != 2)
            return null;
        let letter = (elm.Part == "B") ? "B" : "A";
        let real;
        for(let i = 0; i < 2; i++)
        {
            let s = flx["Slice"+i];
            if(s && s.index_letter == letter)
                real = flx.SliceNumbs[i];
        }
        if(real === undefined)                          // no letter info: lowest slice number = A
        {
            let sorted = [...flx.SliceNumbs].map(Number).sort((x, y) => x - y);
            real = (letter == "A") ? sorted[0] : sorted[1];
        }
        if(real === undefined)
            return null;
        log.info("TX -> slice " + letter + " (" + real + ")");
        return "slice s " + real + " tx=1";
    }

    getRequestedSlice(elm)
    {
        if(elm.Part == "B")
            return 1;
        return 0;
    }

    getRealSlice(nr, flx)
    {
        if(nr == 1)
            return flx.SliceNumbs[1];
        return flx.SliceNumbs[0];
    }
}

module.exports = flexDominator; 