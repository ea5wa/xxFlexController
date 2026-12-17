const easymidi = require('easymidi');
const deviceElement = require("./deviceelement.js");
const readXlsxFile = require('read-excel-file/node');
const log = require("./logger.js");

class controller {
    constructor(config, masteremit, publicdirname) // config.WindowsMidiName, config.MidimapFile
    {
        this.MasterEmitter = masteremit;
        this.Input = null;
        this.Output = null;
        this.MidiOk = false;

        this.OldCalledElement = new deviceElement();
        this.CurrentCalledElement = new deviceElement();

        this.Elements = [];
        this.Elements1 = [];
        this.CurrentLayerName = "Elements";
        this.Config = config;
        this.JogLastEmitMs = {}; // per-element throttle for Type "Jog" (JogCoolDown)

        try
        {
            this.Input = new easymidi.Input(config.WindowsMidiName);
            this.Output = new easymidi.Output(config.WindowsMidiName);
            this.MidiOk = true;
            this.Input.on("message", (msg) => {
                log.debug(msg);
                const m2 = this.remapShift(msg); if(m2) this.handle(m2);
            });
            log.info("MIDI connected: " + config.WindowsMidiName);
        }
        catch(err)
        {
            this.Input = null;
            this.Output = null;
            this.MidiOk = false;
            log.warn("MIDI not available (" + config.WindowsMidiName + "): " + (err && err.message ? err.message : err));
            log.warn("Config editor still works — connect the Starlight and restart when ready.");
        }

        readXlsxFile('./'+publicdirname+'/'+config.MidimapFile, { sheet: "midimap"}).then((rows) => {
            for(let a=0; a < rows.length; a++)
            {
                let item = rows[a];
                this["Elements"].push(new deviceElement(item[0], item[1], item[2], item[3], item[4], item[5], item[6], item[7], item[8], item[9], item[10], item[11]));
            }
        }).catch((err) => {
            log.warn("Could not read midimap sheet: " + (err && err.message ? err.message : err));
        });

        readXlsxFile('./'+publicdirname+'/'+config.MidimapFile, { sheet: "midimap2"}).then((rows) => {
            for(let a=0; a < rows.length; a++)
            {
                let item = rows[a];
                this["Elements1"].push(new deviceElement(item[0], item[1], item[2], item[3], item[4], item[5], item[6], item[7], item[8], item[9], item[10], item[11]));
            }

            if(this.MidiOk)
                setTimeout(() => this.switchLedGreen(), 2000);
        }).catch((err) => {
            log.warn("Could not read midimap2 sheet: " + (err && err.message ? err.message : err));
        });
    }

    // SHIFT permanently held (hardware mod). Verified Starlight SHIFT layer (0-based channels):
    //   deck A 1 -> 4, deck B 2 -> 5 (same note/CC numbers: PLAY, CUE, SYNC, PFL, jog, volume, filter, tempo, vinyl)
    //   mode buttons stay on 1/2 but change note: Hot Cue 0x0F -> 0x11, Loop 0x10 -> 0x12
    //   pads (6/7): Hot Cue 0x08-0x0B, FX 0x28-0x2B (= Hot Cue page), Sampler 0x38-0x3B (= Loop page)
    // With "ShiftLocked": true in configN.json, fold everything back so hercules.xlsx works unchanged.
    remapShift(msg)
    {
        if(!this.Config || this.Config.ShiftLocked !== true || !msg)
            return msg;

        let m = Object.assign({}, msg);
        let note = (m._type == "noteon");

        if(note && m.channel == 0 && m.note == 3)
            return null;                                    // the SHIFT button itself

        if(m.channel == 4) m.channel = 1;                   // deck A shifted -> deck A
        else if(m.channel == 5) m.channel = 2;              // deck B shifted -> deck B
        else if(note && (m.channel == 1 || m.channel == 2))
        {
            if(m.note == 0x11) m.note = 0x0F;               // Hot Cue mode button
            else if(m.note == 0x12) m.note = 0x10;          // Loop mode button
        }
        else if(note && (m.channel == 6 || m.channel == 7))
        {
            if(m.note >= 0x08 && m.note <= 0x0B) m.note -= 0x08;        // Hot Cue (shift)  -> pads 1-4
            else if(m.note >= 0x28 && m.note <= 0x2B) m.note -= 0x28;   // FX               -> pads 1-4
            else if(m.note >= 0x38 && m.note <= 0x3B) m.note -= 0x28;   // Sampler          -> loop pads 1-4
        }
        return m;
    }

    setCurrentLayer(layernr)
    {
        if(layernr==0)
            this.CurrentLayerName = "Elements";
        else
            this.CurrentLayerName = "Elements1";
    }

    closePorts()
    {
        try { if(this.Input) this.Input.close(); } catch(e) {}
        try { if(this.Output) this.Output.close(); } catch(e) {}
        this.MidiOk = false;
    }
}

module.exports = controller; 